// DZHUB · ядро сервера, не зависит от площадки.
// Vercel: api/index.mjs (Neon + Vercel Blob). Cloudflare Pages: deploy/public/_worker.js (Neon + R2).
// handleApi(request, env, path, deps):
//   env  — DATABASE_URL (или POSTGRES_URL), SESSION_SECRET, CENTER_ID (опц.), GEMINI_API_KEY (опц.)
//   deps — { neon, files, schemaSql? }
//     files.kind        — 'blob' | 'r2' | 'r2-direct'
//     files.put(key, bytes, contentType)
//     files.serve(key, request) → Response (отдать файл или редирект на CDN)
//     files.uploadUrl?(key, contentType, size) → ссылка, по которой браузер сам кладёт видео в R2
//     files.clientUpload?(request, verify) → Response (прямая загрузка больших видео в хранилище)

const JSON_H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
export const ok  = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: JSON_H });
export const bad = (m, s = 400) => ok({ error: m }, s);

const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// ─────────────────────────────────── пароли (PBKDF2-SHA256, 150k)

const ITER = 150000;

async function hashPass(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return 'pbkdf2-sha256$' + ITER + '$' + b64u(salt) + '$' + b64u(bits);
}

async function checkPass(pass, stored) {
  const p = String(stored || '').split('$');
  if (p.length !== 4 || p[0] !== 'pbkdf2-sha256') return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(p[2]), iterations: +p[1] }, key, 256);
  const a = b64u(bits), b = p[3];
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ─────────────────────────────────── токен сессии (HMAC-SHA256, 30 дней)

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signToken(payload, secret) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = b64u(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return body + '.' + sig;
}

export async function readToken(token, secret) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const good = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(sig), enc.encode(body));
  if (!good) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return p.exp > Date.now() ? p : null;
  } catch (e) { return null; }
}

// ─────────────────────────────────── помощники

const CENTER = env => env.CENTER_ID || 'c_main';
const isStaff = me => me && (me.role === 'teacher' || me.role === 'owner');

async function auth(req, env) {
  const h = req.headers.get('authorization') || '';
  const token = h.replace(/^Bearer\s+/i, '') || new URL(req.url).searchParams.get('t') || '';
  return readToken(token, env.SESSION_SECRET);
}

// ─────────────────────────────────── схема базы
// Один раз на экземпляр функции: если таблиц ДЗ нет — прогнать schema.sql (он идемпотентный).

let schemaReady = false;

export function splitSql(text) {
  const out = [];
  let cur = '', i = 0, inDollar = false, inQuote = false;
  while (i < text.length) {
    const c = text[i], n2 = text.slice(i, i + 2);
    if (!inDollar && !inQuote && n2 === '--') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
    if (!inQuote && n2 === '$$') { inDollar = !inDollar; cur += n2; i += 2; continue; }
    if (!inDollar && c === "'") inQuote = !inQuote;
    if (!inDollar && !inQuote && c === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

async function ensureSchema(sql, deps) {
  if (schemaReady || !deps.schemaSql) return;
  const r = await sql`select to_regclass('public.homework_submissions') is not null as ok`;
  if (!r[0].ok) {
    for (const st of splitSql(deps.schemaSql)) await sql.query(st);
  }
  // колонка появилась позже таблицы: рабочей базе её добавляет первый запрос
  const c = await sql`select exists(select 1 from information_schema.columns
                                     where table_schema = 'public' and table_name = 'homework_submissions' and column_name = 'answers') as ok`;
  if (!c[0].ok) await sql`alter table homework_submissions add column if not exists answers jsonb`;
  // видео к темам появились позже: таблицу рабочей базе тоже создаёт первый запрос
  const v = await sql`select to_regclass('public.topic_videos') is not null as ok`;
  if (!v[0].ok) await sql`create table if not exists topic_videos (
    topic_id text primary key references topics on delete cascade, url text not null, updated_at timestamptz not null default now())`;
  // тесты: варианты и рисунок живут в самой задаче
  const o = await sql`select exists(select 1 from information_schema.columns
                                     where table_schema = 'public' and table_name = 'homework_tasks' and column_name = 'image') as ok`;
  if (!o[0].ok) await sql`alter table homework_tasks add column if not exists options jsonb, add column if not exists correct smallint,
    add column if not exists traps jsonb, add column if not exists image_key text, add column if not exists image text`;
  schemaReady = true;
}

// ─────────────────────────────────── роутер

export async function handleApi(request, env, path, deps) {
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') return new Response(null, { status: 204 });

  try {
    if (path.startsWith('/photo/')) return photoGet(path.slice(7), deps.files, request);

    const dbUrl = env.DATABASE_URL || env.POSTGRES_URL;
    if (path === '/health' && !dbUrl) return ok({ ok: true, center: CENTER(env), db: false, storage: deps.files.kind });
    if (!dbUrl) return bad('База не подключена: нет DATABASE_URL', 500);
    if (!env.SESSION_SECRET) return bad('Не задан SESSION_SECRET', 500);
    const sql = deps.neon(dbUrl);
    await ensureSchema(sql, deps);
    if (path.startsWith('/task-image/') && method === 'GET') return taskImage(sql, path.slice(12));

    if (path === '/health') {
      const n = await sql`select count(*)::int as n from app_users`;
      return ok({ ok: true, center: CENTER(env), db: true, setup: n[0].n === 0, storage: deps.files.kind, ai: !!env.GEMINI_API_KEY });
    }
    if (path === '/setup'  && method === 'POST') return setup(request, env, sql);
    if (path === '/login'  && method === 'POST') return login(request, env, sql);
    // прямая загрузка видео: проверка входа внутри (токен приходит в clientPayload),
    // а уведомление о завершении присылает само хранилище — без нашего токена
    if (path === '/blob-upload' && method === 'POST' && deps.files.clientUpload) {
      return deps.files.clientUpload(request, async t => { const me = await readToken(String(t || ''), env.SESSION_SECRET); return me; });
    }

    const me = await auth(request, env);
    if (!me) return bad('Нужен вход', 401);

    if (path === '/bootstrap' && method === 'GET')  return bootstrap(env, sql, me);
    if (path === '/bank'      && method === 'PUT')  return putBank(request, env, sql, me);
    if (path === '/attempts'  && method === 'POST') return postAttempts(request, env, sql, me);
    if (path === '/flash'     && method === 'PUT')  return putFlash(request, sql, me);
    if (path === '/photo'     && method === 'POST') return photoPut(request, deps.files);
    if (path === '/password'  && method === 'POST') return setPassword(request, env, sql, me);
    if (path === '/upload'    && method === 'POST') return uploadRaw(request, deps.files);
    if (path === '/upload-url' && method === 'POST' && deps.files.uploadUrl) return uploadUrl(request, deps.files);
    if (path === '/topic-video' && method === 'PUT') return putTopicVideo(request, env, sql, me);
    if (path === '/hw'        && method === 'PUT')  return putHw(request, env, sql, me);
    const sm = /^\/hw\/([\w-]{3,40})\/submit$/.exec(path);
    if (sm && method === 'POST') return submitHw(request, env, sql, me, sm[1]);

    return bad('Нет такого метода: ' + method + ' ' + path, 404);
  } catch (e) {
    return bad(String(e && e.message || e).slice(0, 300), 500);
  }
}

// ─────────────────────────────────── первый запуск

async function setup(request, env, sql) {
  const b = await request.json();
  const cnt = await sql`select count(*)::int as n from app_users`;
  if (cnt[0].n > 0) return bad('DZHUB уже создан — входите логином', 409);
  const login = String(b.login || '').trim().toLowerCase();
  const pass = String(b.pass || '');
  if (login.length < 3 || pass.length < 6) return bad('Логин от 3 символов, пароль от 6');
  const center = CENTER(env);
  await sql`insert into centers (id, title) values (${center}, ${String(b.title || 'DZHUB')})
             on conflict (id) do update set title = excluded.title`;
  await sql`insert into center_settings (center_id) values (${center}) on conflict do nothing`;
  const hash = await hashPass(pass);
  await sql`insert into app_users (id, center_id, role, login, full_name, password_hash)
             values (${'u_' + rndHex(6)}, ${center}, 'owner', ${login}, ${String(b.name || 'Администратор')}, ${hash})`;
  return ok({ ok: true });
}

async function login(request, env, sql) {
  const b = await request.json();
  const login = String(b.login || '').trim().toLowerCase().slice(0, 100);
  const center = CENTER(env);
  // Подбор пароля: с одного адреса 10 промахов за 15 минут на логин, со всех вместе 50.
  // Считаем по адресу, чтобы одноклассник не мог закрыть чужой вход с другого устройства.
  const from = b64u(await crypto.subtle.digest('SHA-256', enc.encode((request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip') || '') + env.SESSION_SECRET))).slice(0, 16);
  const miss = (await sql`select count(*)::int as n, count(*) filter (where payload->>'from' = ${from})::int as here from audit_log
                           where center_id = ${center} and action = 'login.fail' and at > now() - interval '15 minutes' and payload->>'login' = ${login}`)[0];
  if (miss.here >= 10 || miss.n >= 50) return bad('Слишком много неверных попыток. Подожди 15 минут', 429);
  const rows = await sql`select id, role, full_name, group_id, password_hash, active
                          from app_users where center_id = ${CENTER(env)} and login = ${login}`;
  const u = rows[0];
  if (!u || !u.active || !(await checkPass(String(b.pass || ''), u.password_hash))) {
    await sql`insert into audit_log (center_id, action, payload) select id, 'login.fail', ${JSON.stringify({ login, from })} from centers where id = ${center}`;
    await new Promise(r => setTimeout(r, 400));
    return bad('Не тот логин или пароль', 401);
  }
  const token = await signToken({ sub: u.id, role: u.role, exp: Date.now() + 30 * 864e5 }, env.SESSION_SECRET);
  return ok({ token, user: { id: u.id, role: u.role, name: u.full_name, groupId: u.group_id, login } });
}

async function setPassword(request, env, sql, me) {
  const b = await request.json();
  const target = String(b.userId || me.sub);
  if (target !== me.sub && !isStaff(me)) return bad('Нельзя менять чужой пароль', 403);
  if (target !== me.sub && me.role !== 'owner') {
    // учитель сбрасывает пароли только ученикам; владельцу и учителям — только владелец
    const t = await sql`select role from app_users where id = ${target} and center_id = ${CENTER(env)}`;
    if (!t[0] || t[0].role !== 'student') return bad('Пароль учителя или владельца меняет только владелец', 403);
  }
  if (String(b.pass || '').length < 4) return bad('Пароль от 4 символов');
  const hash = await hashPass(String(b.pass));
  await sql`update app_users set password_hash = ${hash} where id = ${target} and center_id = ${CENTER(env)}`;
  return ok({ ok: true });
}

// ─────────────────────────────────── чтение всего состояния

async function bootstrap(env, sql, me) {
  const center = CENTER(env);
  const staff = isStaff(me);
  const now = Date.now();

  const [topics, questions, users, groups, cfg, vids, atts] = await Promise.all([
    sql`select id, no, code, title, published from topics
        where center_id = ${center} and archived_at is null order by no`,
    sql`select q.id, q.topic_id, q.text, q.options, q.correct_index, q.photo_url, q.source
        from questions q join topics t on t.id = q.topic_id
        where t.center_id = ${center} and q.archived_at is null and t.archived_at is null`,
    sql`select u.id, u.role, u.login, u.full_name, u.group_id, g.title as group_title
        from app_users u left join groups g on g.id = u.group_id
        where u.center_id = ${center} and u.active order by u.role, u.full_name`,
    sql`select id, title from groups where center_id = ${center} order by title`,
    sql`select settings, tasks from center_settings where center_id = ${center}`,
    sql`select v.topic_id, v.url from topic_videos v join topics t on t.id = v.topic_id
        where t.center_id = ${center} and t.archived_at is null`,
    staff
      ? sql`select * from attempts where center_id = ${center} order by finished_at`
      : sql`select * from attempts where center_id = ${center} and student_id = ${me.sub} order by finished_at`
  ]);

  const ids = atts.map(a => a.id);
  const [items, proofs, flash] = await Promise.all([
    ids.length ? sql`select attempt_id, ord, question_id, given_index, photo_url from attempt_items
                      where attempt_id = any(${ids}) order by ord` : [],
    ids.length ? sql`select attempt_id, ord, photo_url from attempt_proofs
                      where attempt_id = any(${ids}) order by ord` : [],
    sql`select key, data from flashcards where student_id = ${me.sub}`
  ]);

  const byAtt = {}, prAtt = {};
  items.forEach(i => { (byAtt[i.attempt_id] = byAtt[i.attempt_id] || []).push({ qid: i.question_id, given: i.given_index, photo: i.photo_url || null }); });
  proofs.forEach(p => { (prAtt[p.attempt_id] = prAtt[p.attempt_id] || []).push(p.photo_url); });

  const flashObj = {};
  flash.forEach(f => { flashObj[f.key] = f.data; });

  return ok({
    topics: topics.map(t => ({ id: t.id, no: t.no, code: t.code, title: t.title, published: t.published })),
    topicVideos: Object.fromEntries(vids.map(v => [v.topic_id, v.url])),
    questions: questions.map(q => ({
      id: q.id, topicId: q.topic_id, text: q.text, options: q.options,
      correct: staff ? q.correct_index : null, photo: q.photo_url || null, source: q.source
    })),
    users: users.filter(u => staff || u.id === me.sub).map(u => ({
      id: u.id, role: u.role, login: u.login, name: u.full_name,
      groupId: u.group_id, group: u.group_title || '—'
    })),
    groups: groups.map(g => ({ id: g.id, title: g.title })),
    settings: (cfg[0] && cfg[0].settings) || {},
    bankUrl: staff && /^https:\/\//.test(env.BANK_URL || '') ? env.BANK_URL : null,
    tasks: (cfg[0] && cfg[0].tasks) || { all: {}, byStudent: {} },
    attempts: atts.map(a => ({
      id: a.id, studentId: a.student_id, topicIds: a.topic_ids || [],
      items: byAtt[a.id] || [], proofs: prAtt[a.id] || [],
      raw: a.score_raw, max: a.score_max, pct: a.score_pct, delta: a.delta_pct,
      passed: a.passed, threshold: a.pass_threshold, dur: a.duration_sec, durationSec: a.duration_sec || 0,
      source: a.score_source, proofState: a.proof_state, note: a.note, demo: a.demo,
      startedAt: a.started_at ? Date.parse(a.started_at) : null,
      finishedAt: a.finished_at ? Date.parse(a.finished_at) : null
    })),
    flash: flashObj,
    ...(await hwBundle(sql, center, me, staff, now)),
    now,
    me: me.sub
  });
}

// ─────────────────────────────────── банк, ученики, настройки (пишет только персонал)

async function putBank(request, env, sql, me) {
  if (!isStaff(me)) return bad('Банк пишет только учитель', 403);
  const center = CENTER(env);
  const b = await request.json();

  await sql`insert into centers (id, title) values (${center}, 'DZHUB') on conflict do nothing`;

  if (Array.isArray(b.groups)) {
    // сначала удалить лишние, потом вставить — иначе пересозданный «8A» с новым id упирается в unique(title)
    const keep = b.groups.map(g => g.id);
    await sql`delete from groups where center_id = ${center} and not (id = any(${keep}))`;
    for (const g of b.groups) {
      await sql`insert into groups (id, center_id, title) values (${g.id}, ${center}, ${g.title})
                 on conflict (id) do update set title = excluded.title`;
    }
  }

  const skipped = [];
  if (Array.isArray(b.users)) {
    const keep = b.users.map(u => u.id);
    // владельца и самого себя синком не отключить
    await sql`update app_users set active = false
               where center_id = ${center} and role <> 'owner' and id <> ${me.sub} and not (id = any(${keep}))`;
    // логин удалённого (неактивного) аккаунта освобождаем, чтобы его можно было выдать заново
    const logins = b.users.map(u => String(u.login || '').toLowerCase());
    await sql`update app_users set login = login || '~' || id
               where center_id = ${center} and not active and login = any(${logins}) and not (id = any(${keep}))`;
    const roleOf = {};
    (await sql`select id, role from app_users where center_id = ${center}`).forEach(r => { roleOf[r.id] = r.role; });
    // Пароль задаётся только при создании аккаунта; смена — отдельно, через /password.
    // Синк списка людей пароли не трогает (раньше старый пароль из браузера затирал новый).
    for (const u of b.users) {
      const login = String(u.login || '').toLowerCase();
      try {
        if (roleOf[u.id]) {
          if (roleOf[u.id] === 'owner' && me.role !== 'owner') continue;      // учитель не правит владельца
          const role = roleOf[u.id] === 'owner' ? 'owner' : (u.role === 'owner' ? roleOf[u.id] : u.role);
          await sql`update app_users set role = ${role}, login = ${login}, full_name = ${u.name},
                     group_id = ${u.groupId || null}, active = true
                     where id = ${u.id} and center_id = ${center}`;
        } else if (u.pass && u.role !== 'owner') {
          await sql`insert into app_users (id, center_id, role, login, full_name, group_id, password_hash, active)
                     values (${u.id}, ${center}, ${u.role}, ${login}, ${u.name}, ${u.groupId || null}, ${await hashPass(String(u.pass))}, true)`;
        }
      } catch (e) {
        skipped.push(login);                                   // занятый логин не ломает весь синк
      }
    }
  }

  // Темы ведёт внешний банк задач (id «bank_…»): тогда список из браузера не пишем, иначе старая вкладка
  // отправила бы в архив темы, которых ещё не видела.
  const managed = Array.isArray(b.topics)
    && (await sql`select exists(select 1 from topics where center_id = ${center} and starts_with(id, 'bank_')) as ok`)[0].ok;
  if (Array.isArray(b.topics) && !managed) {
    for (const t of b.topics) {
      await sql`insert into topics (id, center_id, no, code, title, published, archived_at)
                 values (${t.id}, ${center}, ${t.no}, ${t.code || null}, ${t.title}, ${t.published !== false}, null)
                 on conflict (id) do update set no = excluded.no, code = excluded.code,
                   title = excluded.title, published = excluded.published, archived_at = null`;
    }
    const keep = b.topics.map(t => t.id);
    await sql`update topics set archived_at = now()
               where center_id = ${center} and archived_at is null and not (id = any(${keep}))`;
  }

  if (Array.isArray(b.questions)) {
    for (const q of b.questions) {
      await sql`insert into questions (id, topic_id, text, options, correct_index, photo_url, source, archived_at)
                 values (${q.id}, ${q.topicId}, ${q.text}, ${JSON.stringify(q.options)}, ${q.correct}, ${q.photo || null}, ${q.source || 'manual'}, null)
                 on conflict (id) do update set topic_id = excluded.topic_id, text = excluded.text,
                   options = excluded.options, correct_index = excluded.correct_index,
                   photo_url = excluded.photo_url, archived_at = null`;
    }
    const keep = b.questions.map(q => q.id);
    await sql`update questions q set archived_at = now()
               from topics t where t.id = q.topic_id and t.center_id = ${center}
                 and q.archived_at is null and not (q.id = any(${keep}))`;
  }

  if (b.settings || b.tasks) {
    await sql`insert into center_settings (center_id, settings, tasks, updated_at)
               values (${center}, ${JSON.stringify(b.settings || {})}, ${JSON.stringify(b.tasks || {})}, now())
               on conflict (center_id) do update set settings = excluded.settings,
                 tasks = excluded.tasks, updated_at = now()`;
  }

  await sql`insert into audit_log (center_id, actor_id, action, payload)
             values (${center}, ${me.sub}, 'bank.push', ${JSON.stringify({
               topics: (b.topics || []).length, questions: (b.questions || []).length, users: (b.users || []).length
             })})`;

  return ok({ ok: true, skipped });
}

// видео к теме: одна ссылка, пустая — убрать. Плеер по ссылке собирает клиент (videoOf)
async function putTopicVideo(request, env, sql, me) {
  if (!isStaff(me)) return bad('Видео к темам добавляет только учитель', 403);
  const b = await request.json();
  const id = String(b.topicId || ''), url = String(b.url || '').trim();
  const t = await sql`select 1 from topics where id = ${id} and center_id = ${CENTER(env)} and archived_at is null`;
  if (!t.length) return bad('Такой темы нет в базе', 404);
  if (!url) { await sql`delete from topic_videos where topic_id = ${id}`; return ok({ ok: true, url: '' }); }
  let u = null;
  try { u = new URL(url); } catch (e) {}
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || url.length > 1000) return bad('Нужна ссылка на видео');
  await sql`insert into topic_videos (topic_id, url, updated_at) values (${id}, ${url}, now())
             on conflict (topic_id) do update set url = excluded.url, updated_at = now()`;
  return ok({ ok: true, url });
}

// ─────────────────────────────────── попытки (балл считает сервер)

async function postAttempts(request, env, sql, me) {
  const center = CENTER(env);
  const b = await request.json();
  const list = Array.isArray(b.attempts) ? b.attempts : [b.attempt].filter(Boolean);
  if (!list.length) return bad('Пустой список попыток');
  const staff = isStaff(me);

  const cfg = await sql`select settings from center_settings where center_id = ${center}`;
  const defTh = (cfg[0] && cfg[0].settings && cfg[0].settings.threshold) || 70;

  for (const a of list) {
    if (!staff && a.studentId !== me.sub) return bad('Можно писать только свою попытку', 403);

    const items = Array.isArray(a.items) ? a.items : [];
    const qids = items.map(i => i.qid);
    const keys = qids.length
      ? await sql`select id, correct_index from questions where id = any(${qids})`
      : [];
    const correct = {};
    keys.forEach(k => { correct[k.id] = k.correct_index; });

    let raw = 0;
    const max = items.length;
    const scored = items.map((it, ord) => {
      const given = (it.given === null || it.given === undefined) ? -1 : it.given;
      const isOk = correct[it.qid] !== undefined && given === correct[it.qid];
      if (isOk) raw++;
      return { ord, qid: it.qid, given, isOk, photo: it.photo || null };
    });
    const pct = max ? Math.round((100 * raw) / max) : 0;
    const th = (staff && a.threshold) || defTh;

    const prev = await sql`select score_pct from attempts
                            where student_id = ${a.studentId} and center_id = ${center}
                            order by finished_at desc limit 1`;
    const delta = prev[0] ? pct - prev[0].score_pct : null;

    const grp = await sql`select group_id from app_users where id = ${a.studentId}`;

    await sql`insert into attempts (id, center_id, student_id, group_id, topic_ids, score_raw, score_max,
                 score_pct, delta_pct, passed, pass_threshold, duration_sec, score_source, proof_state,
                 note, demo, started_at, finished_at)
               values (${a.id}, ${center}, ${a.studentId}, ${(grp[0] && grp[0].group_id) || null},
                 ${a.topicIds || []}, ${raw}, ${max}, ${pct}, ${delta}, ${pct >= th}, ${th},
                 ${a.dur || a.durationSec || null}, ${a.source === 'photo' ? 'photo' : 'online'},
                 ${a.proofState || 'none'}, ${a.note || null}, ${!!a.demo},
                 ${a.startedAt ? new Date(a.startedAt).toISOString() : null},
                 ${a.finishedAt ? new Date(a.finishedAt).toISOString() : new Date().toISOString()})
               on conflict (id) do update set proof_state = excluded.proof_state, note = excluded.note`;

    await sql`delete from attempt_items where attempt_id = ${a.id}`;
    for (const s of scored) {
      await sql`insert into attempt_items (attempt_id, ord, question_id, given_index, is_correct, photo_url)
                 values (${a.id}, ${s.ord}, ${s.qid}, ${s.given}, ${s.isOk}, ${s.photo})`;
    }

    await sql`delete from attempt_proofs where attempt_id = ${a.id}`;
    const pr = Array.isArray(a.proofs) ? a.proofs : [];
    for (let i = 0; i < pr.length; i++) {
      await sql`insert into attempt_proofs (attempt_id, ord, photo_url) values (${a.id}, ${i}, ${pr[i]})`;
    }
  }

  return ok({ ok: true, saved: list.length });
}

async function putFlash(request, sql, me) {
  const b = await request.json();
  const flash = b.flash || {};
  for (const key of Object.keys(flash)) {
    if (key.indexOf(me.sub + ':') !== 0) continue;
    await sql`insert into flashcards (student_id, key, data, updated_at)
               values (${me.sub}, ${key}, ${JSON.stringify(flash[key])}, now())
               on conflict (student_id, key) do update set data = excluded.data, updated_at = now()`;
  }
  return ok({ ok: true });
}

// ─────────────────────────────────── домашние задания
// Сроки считаются здесь, при чтении: cron у Pages Functions нет.
// Срок ученика = личный (homework_overrides) ?? общий; закрытие = срок + окно просрочки.

const msOf = v => (v === null || v === undefined) ? null : new Date(v).getTime();
const HW_ID = /^[\w-]{3,40}$/;
const rndHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');

function hwTargets(target, sid, gid) {
  const t = target || {}, g = t.groupIds || [], s = t.studentIds || [];
  return (!g.length && !s.length) || g.indexOf(gid) >= 0 || s.indexOf(sid) >= 0;
}

// ── тесты: задача с вариантами. correct — индекс с нуля, ответ ученика — буква исходного порядка
// (на странице варианты у каждого перемешаны, в базу всегда идёт буква как в базе).
export const LETTERS = 'АБВГД';
const isChoice = t => Array.isArray(t.options) && t.options.length > 1;

// Балл за задачи с вариантами; null — в ДЗ таких нет
function choiceScore(tasks, sid, answers) {
  const own = tasks.filter(t => t.student_id === sid), list = (own.length ? own : tasks.filter(t => !t.student_id)).filter(isChoice);
  if (!list.length) return null;
  return { raw: list.filter(t => t.correct !== null && (answers || {})[t.id] === LETTERS[t.correct]).length, max: list.length };
}

// ДЗ, которые ещё кто-то может сдать впервые: верные ответы показывать рано.
// Ждём каждого, кому задано, до его срока с окном просрочки; потом ответы открываются всем.
async function hwWaiting(sql, center, ids, now) {
  if (!ids.length) return new Set();
  const r = await sql`select h.id from homeworks h where h.id = any(${ids}) and exists (
      select 1 from app_users u left join homework_overrides o on o.hw_id = h.id and o.student_id = u.id
       where u.center_id = ${center} and u.role = 'student' and u.active
         and (jsonb_array_length(coalesce(h.target->'groupIds', '[]'::jsonb)) + jsonb_array_length(coalesce(h.target->'studentIds', '[]'::jsonb)) = 0
              or coalesce(h.target->'groupIds', '[]'::jsonb) @> to_jsonb(u.group_id) or coalesce(h.target->'studentIds', '[]'::jsonb) @> to_jsonb(u.id))
         and ${new Date(now).toISOString()}::timestamptz <= coalesce(o.due_at, h.due_at) + h.late_window_h * interval '1 hour'
         and not exists (select 1 from homework_submissions s where s.hw_id = h.id and s.student_id = u.id and not s.archived))`;
  return new Set(r.map(x => x.id));
}

async function taskImage(sql, key) {
  if (!/^[a-f0-9]{24}$/.test(key)) return bad('Нет такого рисунка', 404);
  const r = (await sql`select image from homework_tasks where image_key = ${key} limit 1`)[0];
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec((r && r.image) || '');
  if (!m) return bad('Нет такого рисунка', 404);
  return new Response(unb64u(m[2].replace(/\s+/g, '')), { headers: { 'content-type': m[1], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
}

function hwOut(h) {
  return {
    id: h.id, title: h.title, topicIds: h.topic_ids || [], target: h.target || { groupIds: [], studentIds: [] },
    mode: h.mode, explainVideo: !!h.explain_video, publishAt: msOf(h.publish_at), dueAt: msOf(h.due_at),
    lateWindowH: h.late_window_h || 0, state: h.state, createdBy: h.created_by, createdAt: msOf(h.created_at)
  };
}

function subOut(s, files) {
  return {
    id: s.id, hwId: s.hw_id, studentId: s.student_id, files: files || [],
    submittedAt: msOf(s.submitted_at), late: !!s.late, grade: s.grade === null ? null : s.grade,
    rejected: !!s.rejected, archived: !!s.archived, ai: s.ai || { state: 'none' }, answers: s.answers || {},
    confirmedBy: s.confirmed_by || null, confirmedAt: msOf(s.confirmed_at)
  };
}

async function hwBundle(sql, center, me, staff, now) {
  const empty = { homeworks: [], hwTasks: [], hwOverrides: {}, hwSubmissions: [] };
  const all = await sql`select * from homeworks where center_id = ${center} and archived_at is null order by due_at`;
  let hws = all;
  if (!staff) {
    const u = await sql`select group_id from app_users where id = ${me.sub}`;
    const gid = u[0] ? u[0].group_id : null;
    // ученик не видит черновики и ДЗ до publishAt — фильтр на сервере, не в браузере
    hws = all.filter(h => h.state === 'scheduled' && msOf(h.publish_at) <= now && hwTargets(h.target, me.sub, gid));
  }
  const ids = hws.map(h => h.id);
  if (!ids.length) return empty;

  const [tasks, ovr, subs] = await Promise.all([
    staff
      ? sql`select id, hw_id, student_id, topic_id, n, text, answer, solution, level, options, correct, traps, image_key from homework_tasks where hw_id = any(${ids}) order by hw_id, n`
      : sql`select id, hw_id, student_id, topic_id, n, text, answer, solution, level, options, correct, traps, image_key from homework_tasks where hw_id = any(${ids}) and (student_id is null or student_id = ${me.sub}) order by hw_id, n`,
    staff
      ? sql`select * from homework_overrides where hw_id = any(${ids})`
      : sql`select * from homework_overrides where hw_id = any(${ids}) and student_id = ${me.sub}`,
    staff
      ? sql`select * from homework_submissions where hw_id = any(${ids}) order by submitted_at`
      : sql`select * from homework_submissions where hw_id = any(${ids}) and student_id = ${me.sub} order by submitted_at`
  ]);
  const subIds = subs.map(x => x.id);
  const files = subIds.length
    ? await sql`select submission_id, ord, url, kind from submission_files where submission_id = any(${subIds}) order by ord`
    : [];
  const fBy = {};
  files.forEach(f => { (fBy[f.submission_id] = fBy[f.submission_id] || []).push({ url: f.url, kind: f.kind }); });

  const hwOverrides = {};
  ovr.forEach(o => { (hwOverrides[o.hw_id] = hwOverrides[o.hw_id] || {})[o.student_id] = msOf(o.due_at); });

  // ученику ответы и ошибки закрыты, пока сдали не все
  const waiting = staff ? new Set() : await hwWaiting(sql, center, ids, now);
  const tBy = {};
  tasks.forEach(t => { (tBy[t.hw_id] = tBy[t.hw_id] || []).push(t); });

  return {
    homeworks: hws.map(h => staff ? hwOut(h) : { ...hwOut(h), revealed: !waiting.has(h.id) }),
    hwTasks: tasks.map(t => {
      const show = staff || !waiting.has(t.hw_id);
      return {
        id: t.id, hwId: t.hw_id, studentId: t.student_id || null, topicId: t.topic_id || null, n: t.n,
        text: t.text, answer: show ? (t.answer || null) : null, solution: show ? (t.solution || null) : null,
        level: t.level || null,
        ...(isChoice(t) ? { options: t.options, correct: show ? t.correct : null, traps: show ? (t.traps || []) : [] } : {}),
        ...(t.image_key ? { image: '/api/task-image/' + t.image_key } : {}),
        // ученику сам ответ закрыт, но видно, что он есть: такой ответ просим вписать
        ...(staff ? {} : { hasAnswer: !!t.answer })
      };
    }),
    hwOverrides,
    hwSubmissions: subs.map(x => {
      const score = choiceScore(tBy[x.hw_id] || [], x.student_id, x.answers);
      return { ...subOut(x, fBy[x.id]), ...(score ? { score } : {}) };
    })
  };
}

// ДЗ, задачи, личные сроки и оценки пишет только персонал
async function putHw(request, env, sql, me) {
  if (!isStaff(me)) return bad('Задания пишет только учитель', 403);
  const center = CENTER(env);
  const b = await request.json();
  const hws = Array.isArray(b.homeworks) ? b.homeworks.filter(h => h && HW_ID.test(String(h.id))) : null;

  if (hws) {
    for (const h of hws) {
      const pub = Number(h.publishAt), due = Number(h.dueAt);
      if (!pub || !due || due < pub) return bad('У задания «' + String(h.title || h.id).slice(0, 40) + '» срок раньше публикации');
      const mode = ['photo', 'video', 'any'].indexOf(h.mode) >= 0 ? h.mode : 'photo';
      const target = { groupIds: (h.target && h.target.groupIds) || [], studentIds: (h.target && h.target.studentIds) || [] };
      await sql`insert into homeworks (id, center_id, title, topic_ids, target, mode, explain_video, publish_at, due_at,
                   late_window_h, state, created_by, archived_at)
                 values (${h.id}, ${center}, ${String(h.title || 'ДЗ').slice(0, 200)}, ${h.topicIds || []}, ${JSON.stringify(target)},
                   ${mode}, ${!!h.explainVideo}, ${new Date(pub).toISOString()}, ${new Date(due).toISOString()},
                   ${Math.max(0, Math.min(24 * 30, Number(h.lateWindowH) || 0))}, ${h.state === 'draft' ? 'draft' : 'scheduled'},
                   ${h.createdBy || me.sub}, null)
                 on conflict (id) do update set title = excluded.title, topic_ids = excluded.topic_ids,
                   target = excluded.target, mode = excluded.mode, explain_video = excluded.explain_video,
                   publish_at = excluded.publish_at, due_at = excluded.due_at, late_window_h = excluded.late_window_h,
                   state = excluded.state, archived_at = null
                 where homeworks.center_id = excluded.center_id`;
    }
    // ДЗ может завести и внешняя программа прямо в базе. Удаляем только то, что учитель видел и убрал (known — список из его последнего чтения),
    // иначе открытая вкладка со старым списком заархивирует чужое новое ДЗ. Старая вкладка known не шлёт: такие ДЗ (created_by пуст) не трогаем.
    const keep = hws.map(h => h.id);
    const known = Array.isArray(b.known) ? b.known.map(String) : null;
    await sql`update homeworks set archived_at = now()
               where center_id = ${center} and archived_at is null and not (id = any(${keep}))
                 and (case when ${!!known} then id = any(${known || []}) else created_by is not null end)`;
  }

  const ownRows = await sql`select id from homeworks where center_id = ${center}`;
  const own = new Set(ownRows.map(r => r.id));

  if (Array.isArray(b.hwTasks) && hws) {
    const sent = hws.map(h => h.id).filter(id => own.has(id));
    // задачи теста (с вариантами) заводит Генератор, из браузера их не переписываем и не удаляем
    const tasks = b.hwTasks.filter(t => t && HW_ID.test(String(t.id)) && own.has(t.hwId));
    const keepT = tasks.map(t => t.id);
    if (sent.length) await sql`delete from homework_tasks where hw_id = any(${sent}) and not (id = any(${keepT})) and options is null`;
    for (const t of tasks) {
      await sql`insert into homework_tasks (id, hw_id, student_id, topic_id, n, text, answer, solution, level)
                 values (${t.id}, ${t.hwId}, ${t.studentId || null}, ${t.topicId || null}, ${Number(t.n) || 1},
                   ${String(t.text || '').slice(0, 4000)}, ${t.answer || null}, ${t.solution === '' ? '' : t.solution || null}, ${t.level || null})
                 on conflict (id) do update set student_id = excluded.student_id, topic_id = excluded.topic_id,
                   n = excluded.n, text = excluded.text, answer = excluded.answer,
                   solution = coalesce(excluded.solution, homework_tasks.solution), level = excluded.level
                 where homework_tasks.options is null`;
    }
  }

  if (b.hwOverrides && typeof b.hwOverrides === 'object' && hws) {
    const sent = hws.map(h => h.id).filter(id => own.has(id));
    if (sent.length) await sql`delete from homework_overrides where hw_id = any(${sent})`;
    for (const hwId of Object.keys(b.hwOverrides)) {
      if (!own.has(hwId)) continue;
      const m = b.hwOverrides[hwId] || {};
      for (const sid of Object.keys(m)) {
        if (!Number(m[sid])) continue;
        await sql`insert into homework_overrides (hw_id, student_id, due_at)
                   values (${hwId}, ${sid}, ${new Date(Number(m[sid])).toISOString()})
                   on conflict (hw_id, student_id) do update set due_at = excluded.due_at`;
      }
    }
  }

  // оценка, отклонение, пересдача; ручная оценка без сдачи создаёт пустую сдачу
  if (Array.isArray(b.hwSubmissions)) {
    for (const x of b.hwSubmissions) {
      if (!x || !HW_ID.test(String(x.id)) || !own.has(x.hwId)) continue;
      const g = (x.grade === null || x.grade === undefined) ? null : Math.max(0, Math.min(10, Math.round(Number(x.grade))));
      await sql`insert into homework_submissions (id, hw_id, student_id, submitted_at, late, grade, rejected, archived,
                   confirmed_by, confirmed_at)
                 values (${x.id}, ${x.hwId}, ${x.studentId}, ${new Date(Number(x.submittedAt) || Date.now()).toISOString()},
                   ${!!x.late}, ${g}, ${!!x.rejected}, ${!!x.archived},
                   ${g === null && !x.rejected ? null : me.sub}, ${g === null && !x.rejected ? null : new Date().toISOString()})
                 on conflict (id) do update set grade = excluded.grade, rejected = excluded.rejected,
                   archived = excluded.archived, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at`;
    }
  }

  await sql`insert into audit_log (center_id, actor_id, action, payload)
             values (${center}, ${me.sub}, 'hw.push', ${JSON.stringify({
               homeworks: (hws || []).length, tasks: (b.hwTasks || []).length, grades: (b.hwSubmissions || []).length
             })})`;
  return ok({ ok: true });
}

// сдача ученика: окно проверяет сервер по своему времени
async function submitHw(request, env, sql, me, hwId) {
  if (isStaff(me)) return bad('Сдаёт только ученик', 403);
  const center = CENTER(env);
  const b = await request.json();
  const h = (await sql`select * from homeworks where id = ${hwId} and center_id = ${center} and archived_at is null`)[0];
  if (!h || h.state !== 'scheduled') return bad('Нет такого задания', 404);
  const u = (await sql`select group_id from app_users where id = ${me.sub}`)[0];
  if (!hwTargets(h.target, me.sub, u ? u.group_id : null)) return bad('Это задание назначено не вам', 403);

  const now = Date.now();
  if (msOf(h.publish_at) > now) return bad('Задание ещё не опубликовано', 403);
  const o = (await sql`select due_at from homework_overrides where hw_id = ${hwId} and student_id = ${me.sub}`)[0];
  const due = msOf(o ? o.due_at : h.due_at);
  if (now > due + (h.late_window_h || 0) * 3600e3) return bad('Сдача закрыта — срок и окно просрочки прошли', 403);

  const id = String(b.id || '');
  if (!HW_ID.test(id)) return bad('Нет id сдачи');
  const dup = await sql`select id from homework_submissions where id = ${id}`;
  if (dup.length) return ok({ ok: true, dup: true });

  const files = (Array.isArray(b.files) ? b.files : [])
    .filter(f => f && (f.kind === 'photo' || f.kind === 'video') && /\/photo\/hw\/[a-f0-9]{24}\.(jpg|png|webp|mp4|webm|mov)$/.test(String(f.url)))
    .slice(0, 8);
  const ph = files.filter(f => f.kind === 'photo').length, vd = files.filter(f => f.kind === 'video').length;
  if (h.mode === 'photo' && !ph) return bad('Нужно хотя бы одно фото решения');
  if (h.mode === 'video' && !vd) return bad('Нужно видео решения');
  if (!files.length) return bad('Нет файлов');
  if (h.explain_video && !vd) return bad('Нужно видео-объяснение');

  const prev = await sql`select id, grade, rejected from homework_submissions
                          where hw_id = ${hwId} and student_id = ${me.sub} and not archived`;
  if (prev.some(p => p.grade !== null || p.rejected)) return bad('Работа уже оценена — пересдачу открывает учитель', 409);
  const tasks = await sql`select id, student_id, options, correct from homework_tasks where hw_id = ${hwId} and (student_id is null or student_id = ${me.sub})`;
  // после сдачи теста виден балл, после общей сдачи — ответы: переписать работу уже нельзя
  if (prev.length && tasks.some(isChoice)) return bad('Тест сдаётся один раз — пересдачу открывает учитель', 409);
  if (prev.length && !(await hwWaiting(sql, center, [hwId], now)).has(hwId)) return bad('Ответы уже открыты — пересдачу открывает учитель', 409);
  if (prev.length) await sql`update homework_submissions set archived = true
                              where hw_id = ${hwId} and student_id = ${me.sub} and not archived`;

  const late = now > due;
  const answers = {};
  const sent = b.answers && typeof b.answers === 'object' ? b.answers : {};
  tasks.forEach(t => {
    const a = String(sent[t.id] === undefined || sent[t.id] === null ? '' : sent[t.id]).trim().slice(0, 100);
    if (a && (!isChoice(t) || (a.length === 1 && LETTERS.slice(0, t.options.length).includes(a)))) answers[t.id] = a;
  });
  // все задачи с вариантами — оценку из 10 ставит сервер, учитель может поправить; есть открытые — ждёт учителя
  const score = choiceScore(tasks, me.sub, answers);
  const mine = tasks.filter(t => t.student_id === me.sub), full = (mine.length ? mine : tasks).every(isChoice);
  const grade = score && full ? Math.round((10 * score.raw) / score.max) : null;
  await sql`insert into homework_submissions (id, hw_id, student_id, submitted_at, late, answers, grade, confirmed_by, confirmed_at)
             values (${id}, ${hwId}, ${me.sub}, ${new Date(now).toISOString()}, ${late}, ${JSON.stringify(answers)}, ${grade},
               ${grade === null ? null : 'auto'}, ${grade === null ? null : new Date(now).toISOString()})`;
  for (let i = 0; i < files.length; i++) {
    await sql`insert into submission_files (submission_id, ord, url, kind) values (${id}, ${i}, ${files[i].url}, ${files[i].kind})`;
  }
  return ok({ ok: true, submission: { id, hwId, studentId: me.sub, files, submittedAt: now, late, grade, rejected: false, archived: false, ai: { state: 'none' }, answers, confirmedBy: grade === null ? null : 'auto', ...(score ? { score } : {}) } });
}

// ─────────────────────────────────── фото и видео
// Ключ случайный, 24 hex — угадать нельзя, поэтому чтение открыто:
// <img>/<video> не умеют посылать заголовок авторизации.

export const FILE_KEY = /^(questions|answers|proofs|hw)\/[a-f0-9]{24}\.(jpg|png|webp|mp4|webm|mov)$/;

async function photoPut(request, files) {
  const b = await request.json();
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(b.dataUrl || ''));
  if (!m) return bad('Ожидается data:image/…;base64');
  const bytes = unb64u(m[2].replace(/\+/g, '-').replace(/\//g, '_'));
  if (bytes.length > 700 * 1024) return bad('Файл больше 700 КБ — сожмите сильнее');
  const kind = ['questions', 'answers', 'proofs', 'hw'].indexOf(String(b.kind)) >= 0 ? b.kind : 'answers';
  const key = kind + '/' + rndHex(12) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  await files.put(key, bytes, 'image/' + m[1]);
  return ok({ url: '/api/photo/' + key });
}

// видео ДЗ сырым телом запроса, до 25 МБ (на Vercel тело функции ограничено 4,5 МБ —
// там видео идёт прямой загрузкой в хранилище через /blob-upload)
export const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
export const VIDEO_MAX = 25 * 1024 * 1024;

async function uploadRaw(request, files) {
  const ct = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = VIDEO_EXT[ct];
  if (!ext) return bad('Ожидается видео mp4, webm или mov');
  if (Number(request.headers.get('content-length') || 0) > VIDEO_MAX) return bad('Видео больше 25 МБ', 413);
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) return bad('Пустой файл');
  if (buf.byteLength > VIDEO_MAX) return bad('Видео больше 25 МБ', 413);
  const key = 'hw/' + rndHex(12) + '.' + ext;
  await files.put(key, new Uint8Array(buf), ct);
  return ok({ url: '/api/photo/' + key, kind: 'video' });
}

// Разовая ссылка: браузер отправляет видео прямо в хранилище, минуя лимит функции.
async function uploadUrl(request, files) {
  const b = await request.json(), type = String(b.type || '').toLowerCase(), size = Number(b.size);
  const ext = Object.hasOwn(VIDEO_EXT, type) ? VIDEO_EXT[type] : null;
  if (!ext) return bad('Ожидается видео mp4, webm или mov');
  if (!Number.isInteger(size) || size <= 0) return bad('Пустой файл');
  if (size > VIDEO_MAX) return bad('Видео больше 25 МБ', 413);
  const key = 'hw/' + rndHex(12) + '.' + ext;
  return ok({ put: await files.uploadUrl(key, type, size), url: '/api/photo/' + key });
}

export const MEDIA_TYPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };

export function parseRange(h) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') return { suffix: Number(m[2]) };
  return m[2] === '' ? { offset: Number(m[1]) } : { offset: Number(m[1]), length: Number(m[2]) - Number(m[1]) + 1 };
}

async function photoGet(key, files, request) {
  if (!FILE_KEY.test(key)) return bad('Нет такого файла', 404);
  return files.serve(key, request);
}
