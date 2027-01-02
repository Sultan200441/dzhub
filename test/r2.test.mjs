import test from 'node:test';
import assert from 'node:assert/strict';
import { r2Ready, r2S3Files } from '../server/r2.mjs';
import { handleApi } from '../server/core.mjs';
import { world, PNG } from './world.mjs';

const ENV = { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'sec', R2_BUCKET: 'photos' };
const old = { serve: async () => new Response('old', { status: 200 }) };
// R2 в памяти
function fake(status) {
  const box = new Map(), log = [];
  const f = async r => {
    const k = new URL(r.url).pathname; log.push(r.method);
    assert.match(r.headers.get('authorization') || '', /^AWS4-HMAC-SHA256 .*\/auto\/s3\//);
    if (status) return new Response(null, { status });
    if (r.method === 'PUT') { box.set(k, { type: r.headers.get('content-type'), bytes: new Uint8Array(await r.arrayBuffer()) }); return new Response(null); }
    return new Response(null, { status: box.has(k) ? 200 : 404 });
  };
  return { box, log, f };
}
const K = 'hw/' + 'c'.repeat(24) + '.jpg';

test('без всех четырёх ключей R2 не включается', () => {
  assert.equal(r2Ready(ENV), true);
  for (const k of Object.keys(ENV)) assert.equal(r2Ready({ ...ENV, [k]: ' ' }), false);
});

test('фото уходит в R2 и читается по подписанной ссылке', async () => {
  const s = fake(), files = r2S3Files(ENV, old, s.f), w = await world();
  const api = (m, path, b, t) => handleApi(new Request('http://x/api' + path, { method: m, headers: { authorization: 'Bearer ' + (t || '') }, body: b && JSON.stringify(b) }), { DATABASE_URL: 'x', SESSION_SECRET: 'test-secret' }, path, { neon: () => w.sql, files, schemaSql: 'select 1' });
  const up = await (await api('POST', '/photo', { dataUrl: 'data:image/png;base64,' + PNG, kind: 'hw' }, w.tok.ann)).json();
  assert.match(up.url, /^\/api\/photo\/hw\/[a-f0-9]{24}\.png$/);
  const [path, o] = [...s.box][0];
  assert.equal(path, '/photos/' + up.url.slice(11)); assert.equal(o.type, 'image/png'); assert.deepEqual(Buffer.from(o.bytes), Buffer.from(PNG, 'base64'));
  const r = await api('GET', up.url.slice(4)), r2 = await api('GET', up.url.slice(4)), u = new URL(r.headers.get('location'));
  assert.equal(r.status, 302); assert.equal(u.host, 'acc.r2.cloudflarestorage.com'); assert.ok(u.searchParams.get('X-Amz-Signature'));
  assert.equal(r.headers.get('location'), r2.headers.get('location'));
  assert.equal(r.headers.get('location').includes('sec&'), false);

  // видео: ссылка только вошедшему, тип и размер подписаны
  const v = b => api('POST', '/upload-url', b, w.tok.ann);
  assert.equal((await api('POST', '/upload-url', { type: 'video/mp4', size: 5 })).status, 401);
  assert.equal((await v({ type: 'text/html', size: 5 })).status, 400);
  assert.equal((await v({ type: 'constructor', size: 5 })).status, 400);
  assert.equal((await v({ type: 'video/mp4', size: 26 * 1024 * 1024 })).status, 413);
  const j = await (await v({ type: 'video/mp4', size: 5 })).json();
  assert.equal(new URL(j.put).searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host');
  assert.match(j.url, /^\/api\/photo\/hw\/[a-f0-9]{24}\.mp4$/);
});

test('старый файл читается из прежнего хранилища, сбой R2 не выдаётся за «нет файла»', async () => {
  assert.equal(await (await r2S3Files(ENV, old, fake().f).serve(K)).text(), 'old');
  // удалено по сроку: для картинки надпись, для видео обычный 404
  const none = r2S3Files(ENV, { serve: async () => new Response('{}', { status: 404 }) }, fake().f), g = await none.serve(K);
  assert.equal(g.status, 404); assert.match(g.headers.get('content-type'), /svg/); assert.match(await g.text(), /3 месяца/);
  assert.equal(await (await none.serve(K.replace('jpg', 'mp4'))).text(), '{}');
  const broken = r2S3Files(ENV, old, fake(403).f);
  assert.equal((await broken.serve(K)).status, 502);
  await assert.rejects(broken.put(K, new Uint8Array([1]), 'image/jpeg'), /403/);
});
