# DZHUB

Подготовка к экзамену по методике преподавания математики: темы, банк вопросов, тесты, прувы — и домашние задания со сроками, сдачей фото/видео и пультом учителя.

- `DZHUB - приложение.dc.html` — исходник приложения (Design Component).
- `deploy/` — рабочий контур: Cloudflare Pages + Neon + R2. Инструкция — `deploy/README.md`.
- `DZHUB — архитектура v5 + ТЗ-дельта.md` — актуальная архитектура и план этапов A–D.

## Автодеплой

- **Cloudflare Pages** (`.github/workflows/cloudflare.yml`) — на каждый push в `main`. Нужны секреты репозитория `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; с `DATABASE_URL` схема Neon обновляется сама.
- **Vercel** (`vercel.json`) — проект связан с репозиторием, каждый push в `main` публикуется сам. Сейчас это фронтенд без сервера: приложение работает в локальном режиме на демо-данных (сервер написан под Cloudflare Workers).
- **Демо на GitHub Pages** (`.github/workflows/demo-pages.yml`) — тот же интерфейс без сервера, на демо-данных. Включить: Settings → Pages → Source: GitHub Actions.

Демо-доступы (локальный режим, пароль `1234`): `ustaz` — учитель, `aigerim`, `timur`, `madina` — ученики, `admin` — владелец.
