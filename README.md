# DZHUB

Домашние задания: учитель задаёт ДЗ заранее, ученик сдаёт фото или видео к сроку, учитель проверяет в пульте и ставит оценку из 10. Тесты — отдельное приложение «Центр».

- `DZHUB - приложение.dc.html` — исходник приложения (Design Component).
- `deploy/` — рабочий контур: Cloudflare Pages + Neon + R2. Инструкция — `deploy/README.md`.
- `DZHUB — архитектура v5 + ТЗ-дельта.md` — актуальная архитектура и план этапов A–D.

## Автодеплой

- **Cloudflare Pages** (`.github/workflows/cloudflare.yml`) — на каждый push в `main`. Нужны секреты репозитория `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; с `DATABASE_URL` схема Neon обновляется сама.
- **Vercel** (`vercel.json`) — проект связан с репозиторием, каждый push в `main` публикуется сам. Сейчас это фронтенд без сервера: приложение работает в локальном режиме на демо-данных (сервер написан под Cloudflare Workers).

Демо: https://dzhub.vercel.app — доступы (локальный режим, пароль `1234`): `ustaz` — учитель, `aigerim`, `timur`, `madina`, `damir`, `nurzhan` — ученики, `admin` — владелец.
