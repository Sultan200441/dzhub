// DZHUB · сервер на Vercel. Все запросы /api/* сюда переписывает vercel.json (?__p=<путь>).
// База — Neon Postgres (DATABASE_URL из интеграции), файлы — Vercel Blob (BLOB_READ_WRITE_TOKEN).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { handleApi } from '../server/core.mjs';
import { blobFiles } from '../server/blob.mjs';

let schemaSql = null;
try { schemaSql = readFileSync(join(process.cwd(), 'deploy', 'schema.sql'), 'utf8'); } catch (e) { schemaSql = null; }

const files = blobFiles(process.env);

function pathOf(request) {
  const u = new URL(request.url);
  const p = u.searchParams.get('__p');
  if (p !== null) return '/' + decodeURIComponent(p).replace(/^\/+/, '');
  return u.pathname.replace(/^\/api/, '') || '/';
}

async function handle(request) {
  return handleApi(request, process.env, pathOf(request), { neon, files, schemaSql });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
