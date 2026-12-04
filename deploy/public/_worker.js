// DZHUB · сервер · Cloudflare Pages (advanced mode: public/_worker.js) — запасная площадка.
// Основной сервер теперь на Vercel (api/index.mjs). Логика общая: server/core.mjs.
// Переменные: DATABASE_URL, SESSION_SECRET, CENTER_ID (опц.), PHOTOS (R2 binding).

import { neon } from '@neondatabase/serverless';
import { handleApi, bad, parseRange, MEDIA_TYPE } from '../../server/core.mjs';

function r2Files(bucket) {
  return {
    kind: 'r2',
    async put(key, bytes, contentType) {
      if (!bucket) throw new Error('R2-бакет PHOTOS не привязан');
      await bucket.put(key, bytes, { httpMetadata: { contentType } });
    },
    async serve(key, request) {
      if (!bucket) return bad('R2-бакет PHOTOS не привязан', 500);
      // Range нужен видео: без 206 Safari на iPhone не проигрывает ролик
      const range = request ? parseRange(request.headers.get('range')) : null;
      const obj = await bucket.get(key, range ? { range } : undefined);
      if (!obj) return bad('Нет такого файла', 404);
      const ext = key.split('.').pop();
      const h = {
        'content-type': obj.httpMetadata?.contentType || MEDIA_TYPE[ext] || 'application/octet-stream',
        'cache-control': 'public, max-age=31536000, immutable',
        'accept-ranges': 'bytes'
      };
      if (range && obj.size) {
        const off = range.suffix !== undefined ? Math.max(0, obj.size - range.suffix) : range.offset;
        const len = range.suffix !== undefined ? Math.min(range.suffix, obj.size) : (range.length !== undefined ? range.length : obj.size - off);
        h['content-range'] = 'bytes ' + off + '-' + (off + len - 1) + '/' + obj.size;
        h['content-length'] = String(len);
        return new Response(obj.body, { status: 206, headers: h });
      }
      return new Response(obj.body, { headers: h });
    }
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return handleApi(request, env, url.pathname.slice(4) || '/', { neon, files: r2Files(env.PHOTOS) });
  }
};
