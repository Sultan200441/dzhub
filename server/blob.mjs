// Файлы ДЗ в Vercel Blob. Ключи те же, что в R2 (hw/<24 hex>.<ext>), адреса в базе — /api/photo/<ключ>:
// при чтении сервер отвечает редиректом на CDN хранилища (Range для видео отдаёт сам CDN).
import { put, head } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import { FILE_KEY, VIDEO_EXT, VIDEO_MAX, bad } from './core.mjs';

const urlCache = new Map();

export function blobFiles(env) {
  const token = env.BLOB_READ_WRITE_TOKEN;
  return {
    kind: 'blob',
    async put(key, bytes, contentType) {
      if (!token) throw new Error('Хранилище Vercel Blob не подключено');
      const r = await put(key, Buffer.from(bytes), { access: 'public', contentType, addRandomSuffix: false, token });
      urlCache.set(key, r.url);
    },
    async serve(key) {
      if (!token) return bad('Хранилище Vercel Blob не подключено', 500);
      let url = urlCache.get(key);
      if (!url) {
        try { url = (await head(key, { token })).url; } catch (e) { return bad('Нет такого файла', 404); }
        urlCache.set(key, url);
      }
      return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'public, max-age=31536000, immutable' } });
    },
    // браузер грузит видео прямо в Blob; сервер только выдаёт разовый токен на конкретный ключ
    async clientUpload(request, verify) {
      if (!token) return bad('Хранилище Vercel Blob не подключено', 500);
      const body = await request.json();
      try {
        const out = await handleUpload({
          body, request, token,
          onBeforeGenerateToken: async (pathname, clientPayload) => {
            const me = await verify(clientPayload);
            if (!me) throw new Error('Нужен вход');
            if (!FILE_KEY.test(pathname) || !pathname.startsWith('hw/')) throw new Error('Недопустимое имя файла');
            return {
              allowedContentTypes: Object.keys(VIDEO_EXT),
              maximumSizeInBytes: VIDEO_MAX,
              addRandomSuffix: false,
              tokenPayload: JSON.stringify({ sub: me.sub })
            };
          },
          onUploadCompleted: async () => {}
        });
        return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
      } catch (e) {
        return bad(String(e && e.message || e).slice(0, 200), 400);
      }
    }
  };
}
