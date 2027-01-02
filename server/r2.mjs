// Файлы ДЗ в Cloudflare R2 через его S3-API (сервер работает на Vercel, привязки бакета здесь нет).
// Бакет закрытый: чтение — редирект на подписанную ссылку, Range для видео отдаёт сам R2.
// Файла нет в R2 — значит, он загружен раньше и лежит в прежнем хранилище (old).
import { AwsClient } from 'aws4fetch';
import { bad } from './core.mjs';

const DAY = 86400;
const VARS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'];
export const r2Ready = env => VARS.every(k => String(env[k] || '').trim());

// Старые фото бакет удаляет сам (правило Lifecycle). Вместо битой картинки — надпись: <img> рисует SVG и при 404.
const gone = () => new Response('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#eee"/><text x="240" y="152" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#555">Фото уже нет</text><text x="240" y="186" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#555">Фото хранятся 3 месяца</text></svg>',
  { status: 404, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' } });

export function r2S3Files(env, old, fetchFn = (...a) => fetch(...a)) {
  const v = k => String(env[k]).trim();
  const aws = new AwsClient({ accessKeyId: v('R2_ACCESS_KEY_ID'), secretAccessKey: v('R2_SECRET_ACCESS_KEY'), service: 's3', region: 'auto' });
  const base = 'https://' + v('R2_ACCOUNT_ID') + '.r2.cloudflarestorage.com/' + v('R2_BUCKET') + '/';
  const here = new Set();
  const req = async (key, init) => fetchFn(await aws.sign(base + key, init));
  const presign = async (key, seconds, init = {}, aws2 = {}) => {
    const u = new URL(base + key);
    u.searchParams.set('X-Amz-Expires', String(seconds));
    return (await aws.sign(u, { ...init, aws: { signQuery: true, ...aws2 } })).url;
  };
  return {
    kind: 'r2-direct',
    async put(key, bytes, contentType) {
      const r = await req(key, { method: 'PUT', body: bytes, headers: { 'content-type': contentType, 'cache-control': 'private, max-age=31536000, immutable' } });
      if (!r.ok) throw new Error('Хранилище R2 не приняло файл (' + r.status + ')');
      here.add(key);
    },
    async serve(key, request) {
      if (!here.has(key)) {
        const r = await req(key, { method: 'HEAD' });
        if (r.status === 404) {
          const o = await old.serve(key, request);
          return o.status === 404 && /\.(jpg|png|webp)$/.test(key) ? gone() : o;
        }
        if (!r.ok) return bad('Хранилище R2 не отвечает (' + r.status + ')', 502);
        here.add(key);
      }
      // Подпись от начала суток: в течение дня ссылка одна и та же, и браузер не качает фото заново.
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'T000000Z';
      const url = await presign(key, 2 * DAY, { method: 'GET' }, { datetime: day });
      return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'private, max-age=3600' } });
    },
    // Видео браузер кладёт прямо в R2. Тип и размер входят в подпись: другой файл по этой ссылке не пройдёт.
    uploadUrl: (key, contentType, size) =>
      presign(key, 900, { method: 'PUT', headers: { 'content-type': contentType, 'content-length': String(size) } }, { allHeaders: true })
  };
}
