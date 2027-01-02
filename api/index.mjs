// DZHUB · сервер на Vercel. Все запросы /api/* сюда переписывает vercel.json (?__p=<путь>).
// База — Neon Postgres (DATABASE_URL из интеграции), файлы — Cloudflare R2 (R2_*) или Vercel Blob (BLOB_READ_WRITE_TOKEN).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { handleApi } from '../server/core.mjs';
import { blobFiles } from '../server/blob.mjs';
import { r2Ready, r2S3Files } from '../server/r2.mjs';

let schemaSql = null;
try { schemaSql = readFileSync(join(process.cwd(), 'deploy', 'schema.sql'), 'utf8'); } catch (e) { schemaSql = null; }

// Заданы ключи R2 — новые файлы идут туда, старые читаются из Blob. Не заданы — всё как раньше.
const blob = blobFiles(process.env);
const files = r2Ready(process.env) ? r2S3Files(process.env, blob) : blob;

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
