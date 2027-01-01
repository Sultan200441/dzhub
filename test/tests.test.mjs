import test from 'node:test';
import assert from 'node:assert/strict';
import { world, TEST } from './world.mjs';

const secret = b => b.hwTasks.some(t => t.answer || t.solution || (t.correct ?? null) !== null || (t.traps || []).length);

test('тест: балл сразу, ответы только когда сдали все, сдать можно один раз', async () => {
  const w = await world();
  await w.hw('hw_t', TEST);
  let b = await w.boot('ann');
  assert.equal(b.hwTasks[0].options.length, 5);
  assert.equal(b.homeworks[0].revealed, false);
  assert.equal(secret(b), false);
  assert.equal((await w.submit('ann', 'hw_t', {}, 1, [])).status, 400, 'без фото нельзя');

  const r = await w.submit('ann', 'hw_t', { hw_t_1: 'В', hw_t_2: 'Б', hw_t_3: 'Ж' });
  assert.deepEqual([r.status, r.json.submission.score, r.json.submission.grade], [200, { raw: 1, max: 3 }, 3]);
  assert.deepEqual(r.json.submission.answers, { hw_t_1: 'В', hw_t_2: 'Б' }, 'чужая буква не принимается');
  assert.equal(JSON.stringify(r.json).includes('correct'), false);
  b = await w.boot('ann');
  assert.equal(secret(b), false, 'сдал сам, но не все');
  assert.deepEqual(b.hwSubmissions[0].score, { raw: 1, max: 3 });
  assert.equal((await w.submit('ann', 'hw_t', { hw_t_1: 'В' }, 2)).status, 409);

  await w.submit('bob', 'hw_t', { hw_t_1: 'В', hw_t_2: 'А', hw_t_3: 'Д' });
  assert.equal(secret(await w.boot('bob')), false);
  await w.submit('cat', 'hw_t', {});
  b = await w.boot('ann');
  assert.equal(b.homeworks[0].revealed, true);
  assert.deepEqual([b.hwTasks[0].correct, b.hwTasks[0].solution, b.hwTasks[0].traps.length], [2, '3x = 18, x = 6.', 1]);
  const t = await w.boot('boss');
  assert.deepEqual(t.hwSubmissions.map(x => x.grade).sort((a, c) => a - c), [0, 3, 10]);
  assert.equal(t.hwSubmissions[0].confirmedBy, 'auto');
});

test('срок вышел: ответы открыты; личный срок одноклассника держит их закрытыми', async () => {
  const w = await world();
  await w.hw('hw_old', TEST, Date.now() - 3600e3);
  assert.equal(secret(await w.boot('ann')), true);
  await w.sql`insert into homework_overrides values ('hw_old', 'u_bob', ${new Date(Date.now() + 3600e3).toISOString()})`;
  assert.equal(secret(await w.boot('ann')), false);
});

test('обычное ДЗ: оценка одному не открывает ответы; после открытия пересдать нельзя', async () => {
  const w = await world();
  await w.hw('hw_o', [{ text: '1 + 1', answer: '2' }]);
  const r = await w.submit('ann', 'hw_o', { hw_o_1: '3' });
  assert.deepEqual([r.json.submission.grade, r.json.submission.score], [null, undefined]);
  assert.equal((await w.submit('ann', 'hw_o', { hw_o_1: '4' }, 2)).status, 200, 'пока закрыто, можно исправить');
  await w.sql`update homework_submissions set grade = 5 where id = 'sub_hw_o_ann_2'`;
  assert.equal(secret(await w.boot('ann')), false);
  await w.submit('bob', 'hw_o', {}); await w.submit('cat', 'hw_o', {});
  assert.equal(secret(await w.boot('bob')), true);
  assert.equal((await w.submit('bob', 'hw_o', { hw_o_1: '2' }, 2)).status, 409);
});

test('смешанный: балл за варианты, оценка ждёт учителя', async () => {
  const w = await world();
  await w.hw('hw_m', [TEST[0], { text: 'Докажи', answer: null }]);
  const r = await w.submit('ann', 'hw_m', { hw_m_1: 'В' });
  assert.deepEqual([r.json.submission.score, r.json.submission.grade], [{ raw: 1, max: 1 }, null]);
});

test('правка ДЗ из браузера не стирает варианты, правка обычной задачи не теряет решение; пересдачу открывает учитель', async () => {
  const w = await world();
  await w.hw('hw_t', TEST); await w.hw('hw_o', [{ text: '1 + 1', answer: '2', solution: 'сложить' }]);
  await w.submit('ann', 'hw_t', {});
  const b = await w.boot('boss'), strip = b.hwTasks.map(t => ({ id: t.id, hwId: t.hwId, n: t.n, text: t.text, answer: 'взлом', solution: null }));
  assert.equal((await w.call('PUT', '/hw', { homeworks: b.homeworks, hwTasks: strip.filter(t => t.id !== 'hw_t_3'), known: [] }, w.boss)).status, 200);
  const rows = await w.sql`select id, answer, solution, options is not null as o from homework_tasks order by id`;
  assert.deepEqual(rows.map(r => [r.id, r.answer, r.o]), [['hw_o_1', 'взлом', false], ['hw_t_1', 'В', true], ['hw_t_2', 'А', true], ['hw_t_3', 'Д', true]]);
  assert.equal(rows[0].solution, 'сложить');
  const sub = b.hwSubmissions[0];
  await w.call('PUT', '/hw', { hwSubmissions: [{ ...sub, archived: true }] }, w.boss);
  assert.equal((await w.submit('ann', 'hw_t', { hw_t_1: 'В' }, 2)).json.submission.score.raw, 1);
});

test('рисунок, старые вопросы без ключа, порог не из запроса, лимит входа', async () => {
  const w = await world();
  await w.hw('hw_t', TEST);
  const b = await w.boot('ann');
  const img = await w.call('GET', b.hwTasks[0].image.replace('/api', ''));
  assert.deepEqual([img.status, img.type, img.bytes[1]], [200, 'image/png', 0x50]);
  assert.equal(b.questions[0].correct, null);
  assert.equal((await w.boot('boss')).questions[0].correct, 2);
  await w.call('POST', '/attempts', { attempt: { id: 'att_1', studentId: 'u_ann', topicIds: ['top_1'], threshold: 0, items: [{ qid: 'q1', given: 0 }] } }, w.tok.ann);
  assert.equal((await w.sql`select passed from attempts`)[0].passed, false);

  const first = await w.call('POST', '/login', { login: 'bob', pass: 'no' });
  assert.equal(first.status, 401);
  for (let i = 0; i < 9; i++) await w.sql`insert into audit_log (center_id, action, payload) select center_id, action, payload from audit_log where action = 'login.fail' limit 1`;
  assert.equal((await w.call('POST', '/login', { login: 'bob', pass: 'pass' })).status, 429);
  assert.equal((await w.call('POST', '/login', { login: 'ann', pass: 'pass' })).status, 200);
});

test('рабочая база без новых колонок получает их сама', async () => {
  const w = await world();
  await w.sql.query('alter table homework_tasks drop column options, drop column correct, drop column traps, drop column image_key, drop column image');
  const fresh = await import('../server/core.mjs?fresh');
  const r = await fresh.handleApi(new Request('http://x/api/health'), { DATABASE_URL: 'x', SESSION_SECRET: 's' }, '/health', { neon: () => w.sql, files: { kind: 'blob' }, schemaSql: '' + 'select 1' });
  assert.equal(r.status, 200);
  await w.hw('hw_t', TEST);
});
