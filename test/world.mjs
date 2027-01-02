// Тестовый центр на PGlite: тот же сервер, база в памяти. Имена вымышленные.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';

const H = 3600e3;
let n = 0;
// как драйвер Neon: массив уходит литералом Postgres
const arg = v => (Array.isArray(v) ? '{' + v.map(x => JSON.stringify(String(x))).join(',') + '}' : v);
export async function world() {
  // «схема готова» помнит модуль, поэтому каждой базе свой экземпляр сервера
  const { handleApi } = await import('../server/core.mjs?w=' + ++n);
  const pg = new PGlite({ extensions: { citext } });
  const sql = async (s, ...v) => (await pg.query(s.reduce((q, part, i) => q + '$' + i + part), v.map(arg), { serializers: {} })).rows;
  sql.query = async (t, v) => (await pg.query(t, v)).rows;
  const env = { DATABASE_URL: 'x', SESSION_SECRET: 'test-secret' };
  const files = { kind: 'blob', put: async () => {}, serve: async () => new Response(null, { status: 404 }) };
  const deps = { neon: () => sql, files, schemaSql: readFileSync(new URL('../deploy/schema.sql', import.meta.url), 'utf8') };
  const handle = (req, path) => handleApi(req, env, path, deps);
  const call = async (method, path, body, token) => {
    const r = await handle(new Request('http://x/api' + path, { method, headers: { authorization: 'Bearer ' + (token || ''), 'x-real-ip': '1.1.1.1' }, body: body ? JSON.stringify(body) : undefined }), path);
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, type: ct, json: ct.includes('json') ? await r.json() : null, bytes: ct.includes('json') ? null : new Uint8Array(await r.arrayBuffer()) };
  };
  await call('POST', '/setup', { login: 'boss', pass: 'secret1', name: 'Учитель' });
  const boss = (await call('POST', '/login', { login: 'boss', pass: 'secret1' })).json.token;
  await call('PUT', '/bank', {
    groups: [{ id: 'g1', title: '8 А' }], topics: [{ id: 'top_1', no: 1, title: 'Уравнения' }],
    questions: [{ id: 'q1', topicId: 'top_1', text: 'старый вопрос', options: ['1', '2', '3', '4', '5'], correct: 2 }],
    users: ['ann', 'bob', 'cat'].map((l, i) => ({ id: 'u_' + l, role: 'student', login: l, name: 'Ученик ' + (i + 1), groupId: 'g1', pass: 'pass' }))
  }, boss);
  const tok = {};
  for (const l of ['ann', 'bob', 'cat']) tok[l] = (await call('POST', '/login', { login: l, pass: 'pass' })).json.token;
  // так тест кладёт в базу ядро
  const hw = async (id, tasks, due = Date.now() + 24 * H) => {
    await sql`insert into homeworks (id, center_id, title, topic_ids, target, publish_at, due_at) values (${id}, 'c_main', ${'Тест ' + id}, ${['top_1']}, ${JSON.stringify({ groupIds: ['g1'], studentIds: [] })}, ${new Date(Date.now() - 48 * H).toISOString()}, ${new Date(due).toISOString()})`;
    for (const [i, t] of tasks.entries()) await sql`insert into homework_tasks (id, hw_id, n, text, answer, solution, options, correct, traps, image_key, image)
      values (${id + '_' + (i + 1)}, ${id}, ${i + 1}, ${t.text}, ${t.answer}, ${t.solution || null}, ${t.options ? JSON.stringify(t.options) : null}, ${t.correct ?? null}, ${t.traps ? JSON.stringify(t.traps) : null}, ${t.image_key || null}, ${t.image || null})`;
  };
  const photo = [{ kind: 'photo', url: '/api/photo/hw/' + 'a'.repeat(24) + '.jpg' }];
  const submit = (l, id, answers, n = 1, f = photo) => call('POST', `/hw/${id}/submit`, { id: `sub_${id}_${l}_${n}`, files: f, answers }, tok[l]);
  const boot = async l => (await call('GET', '/bootstrap', null, l === 'boss' ? boss : tok[l])).json;
  return { pg, sql, handle, call, boss, tok, hw, submit, boot };
}
export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const TEST = [
  { text: 'Реши: 3x − 7 = 11', answer: 'В', options: ['x = 4', 'x = 4/3', 'x = 6', 'x = 18', 'x = −6'], correct: 2, solution: '3x = 18, x = 6.', traps: [{ option: 1, title: 'перенос без смены знака' }], image_key: 'b'.repeat(24), image: 'data:image/png;base64,' + PNG },
  { text: 'Реши: 2(x + 3) = 10', answer: 'А', options: ['x = 2', 'x = 3,5', 'x = 8', 'x = 5', 'x = −2'], correct: 0, solution: 'x + 3 = 5, x = 2.' },
  { text: 'Реши: 5 − x = 9', answer: 'Д', options: ['x = 4', 'x = 14', 'x = 9/5', 'x = −14', 'x = −4'], correct: 4 }
];
