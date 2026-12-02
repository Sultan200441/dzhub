# БЛОК 1. СИСТЕМНЫЙ ПРОМПТ И ПОЛНАЯ АРХИТЕКТУРА ПРОЕКТА «DZHUB» (v6 — только ДЗ)

Ты — системный архитектор и senior full-stack инженер. Ниже — полная актуальная архитектура веб-приложения «DZHUB» (бывший «Центр»).

## ⚠️ v6 (2 дек 2026): DZHUB — ТОЛЬКО ДОМАШНИЕ ЗАДАНИЯ
Тесты живут отдельным приложением «Центр». Всё, что ниже описано про тесты, к DZHUB больше не относится.
- **Удалено из DZHUB:** экраны `topics`, `build`, `test`, `result`, `cards`, `hist`, `klass`, `heat`, `tasks`, `attempt`, `bank`; порог «сдал»; лимиты попыток; прувы к тестам; сравнение «дома / в тесте» в пульте; методы `makeAttempt`, `topicPct`, `allowed`, `assignApply`, `grant*`, `*Proof`, `buildRun`, `answer`, `finishTest`, `saveQuestion`, `parsePaste`, `markCard` и др.
- **Осталось (10 экранов):** `login`; ученик — `hwlist`, `hwdo`; учитель — `hwboard` (стартовый), `hw`, `hwcheck`, `pupils`, `student` (карточка только по ДЗ + средняя по темам), `themes` (список тем + добавить/удалить тему без ДЗ, view-model `tp`); владелец — `sys`, `people`.
- **Вкладки:** учитель — `Пульт ДЗ`, `ДЗ`, `Ученики`, `Темы`; ученик — `Домашние задания`; владелец — `Системы`, `Люди`.
- **Данные тестов** (`questions`, `attempts`, `flash`, `tasks`, `settings`) клиент не показывает, но хранит и отдаёт в `PUT /api/bank` как есть — чтобы синк не заархивировал их в базе. Сервер и схема не менялись.
- **Демо:** `seed()` — только темы и люди; демо-ДЗ по-прежнему из `seedHw()`.

## ПРОТОКОЛ РАБОТЫ (ЭКОНОМИЯ ТОКЕНОВ — СТРОГО ОБЯЗАТЕЛЬНО)
1. **ФАЗА 1 (архитектура текстом).**
   - ЗАПРЕЩЕНО генерировать код приложения, HTML-файлы, артефакты или полные листинги.
   - ЗАПРЕЩЕНО пересказывать задачу, писать вводные фразы и резюме.
   - Изменения в логику, экраны, роли, API и схему данных — **только текстом**.
   - На каждую правку: (а) затронутые узлы, (б) конфликты с текущими правилами/данными, (в) подтверждение новой логики.
2. **По команде «ФИКСИРУЙ»** — строго два блока:
   - Блок 1: **Обновлённая архитектура** (полный актуальный текст этого документа).
   - Блок 2: **ТЗ-дельта («Было → Стало»)** — точечные изменения по файлам, экранам, view-model, методам и API.
3. **ФАЗА 2 (код).** Я прикрепляю файлы кода + ТЗ-дельту и называю этап (A / B / C / D, см. §6).
   - Файлы: `DZHUB - приложение.dc.html`, `deploy/public/_worker.js`, `deploy/schema.sql`.
   - `deploy/public/index.html` — бандл: шаблон из `.dc.html`, закодированный (`sc-camel-*`, `sc-raw-*` для таблиц), лежит JSON-строкой в `<script type="__bundler/template">`. После правок `.dc.html` бандл пересобирается, руками не правится.
   - Делаем **только названный этап**, остальные пункты дельты не трогаем.
   - ЗАПРЕЩЕНО выводить файл целиком.
   - Правки ТОЛЬКО точечными патчами `SEARCH / REPLACE` с 2–3 строками уникального контекста, строго сверху вниз по каждому файлу; файлы — по очереди: `schema.sql` → `_worker.js` → `.dc.html`.

---

## 1. СУТЬ ПРОДУКТА И СТЕК
- **Назначение:** платформа подготовки к экзамену (методика преподавания математики, Казахстан, вопросы на казахском, интерфейс на русском/казахском) + домашние задания с ИИ-проверкой.
- **Ось продукта (тесты):** `Тема → Банк вопросов → Назначение тем и лимита попыток → Сборка теста → Попытка + Прув → Карточка результата / Тепловая карта`.
- **Ось продукта (ДЗ):** `КТП → Темы с плановыми датами → Уровень ученика по теме (1–10) → ДЗ с персональными вариантами (Gemini по промпту учителя) → Публикация заранее (publishAt) → Сдача фото/видео → ИИ-проверка + сигналы подлинности → Подтверждение оценки учителем (0–10) → Пульт ДЗ`.
- **Дизайн-система:** `Modernist` (`_ds/modernist-431d9742-70e0-4667-871f-52bebde986f6/styles.css`) — плоско, `border-radius: 0`, красный акцент (`--color-accent`), границы `2px solid var(--color-divider)`, выравнивание влево, моноширинные счётчики.
- **Фронтенд-движок (`support.js` — `dc-runtime` поверх React 18):**
  - Один Design Component файл `DZHUB - приложение.dc.html` (+ продакшен-бандл `deploy/public/index.html`).
  - Разметка в `<x-dc>`, стили/скрипты в `<helmet>`, логика в `<script type="text/x-dc" data-dc-script>` с `class Component extends DCLogic`.
  - **Ограничение шаблонизатора (КРИТИЧНО):** в `<x-dc>` работают только `<sc-if value="{{ ... }}">`, `<sc-for list="{{ ... }}" as="x">` и `{{ expr }}`. В `{{ }}` — **только** пути свойств, индексация, `!`, `===`, `!==`, `==`, `!=`, литералы. Никаких тернарников, вызовов и арифметики — вся логика, классы, тексты статусов и обработчики считаются в `renderVals()`.
  - **Медиа в шаблоне:** `<img>`/`<video>` пишем с `sc-camel-src="{{ url }}"` (и `sc-camel-href` у ссылок): обычный `src="{{ }}"` браузер запрашивает буквально ещё до рендера. Картинки через `background-image: url({{ }})` не годятся для data-URL: рантайм режет `style` по `;`. Булевы атрибуты — `controls="{{ true }}"`, `multiple="{{ true }}"`, `disabled="{{ x.dis }}"`.
- **Бэкенд и деплой:**
  - **Cloudflare Pages** — фронтенд + Pages Functions API (`/api`, `deploy/public/_worker.js`). **Cron нет** → все статусы по срокам считаются при чтении.
  - **Neon (PostgreSQL 15+)** — `deploy/schema.sql` (референс — корневой `schema.sql`).
  - **Cloudflare R2** (`centr-photos`) — папки `questions/`, `answers/`, `proofs/`, `hw/`, `ktp/`. Фото: клиент сжимает до `760px`, JPEG `q72`, сервер режет `> 700 КБ`. **Видео ДЗ:** `≤ 60 с`, `≤ 25 МБ`, без сжатия, сырой upload. Файлы КТП (`pdf/docx/xlsx`) `≤ 10 МБ`. В БД — только пути.
  - **Gemini API** — только с сервера. Секреты Pages: `GEMINI_API_KEY`, `GEMINI_MODEL`. Фото/видео: inline до 20 МБ, больше — через Gemini File API. Ответы запрашиваются строго в JSON по схеме (`responseSchema`). **Только платный тариф** (данные детей не должны идти на обучение модели).
  - **Авторизация:** логин/пароль без почты, PBKDF2-SHA256 (150 000 итераций), подписанный Bearer-токен на 30 дней (`localStorage['centr.api.v1']`). Сервер сам пересчитывает баллы тестов по своим ключам.
  - **Автономный режим:** без `/api/health` — локально на демо-данных `localStorage['centr.mvp.v4']` (ключ не меняется, версия схемы — `db.ver = 5`). ДЗ, сдача и ручная оценка работают; генерация, ИИ-проверка и импорт КТП недоступны (кнопки неактивны с подписью «Нужен сервер»).

---

## 2. РОЛИ, ВКЛАДКИ И КАРТА ЭКРАНОВ (20 экранов)
Переключение через `state.screen`, булевы флаги в `renderVals().scr.*`.

### Без авторизации
1. **`login`** (`lg`): Логин/Пароль. В локальном режиме — кликабельный список демо-доступов (пароль `1234`: `admin`, `ustaz`, `aigerim`, `timur`, `damir`, `madina`, `nurzhan`); при живом сервере скрыт.

### Роль `student` — вкладки: `Темы`, `ДЗ`, `Карточки`, `История`
2. **`topics`** (`tp`): сетка тем. Статус: `не назначено` / `попытки us/al` / `лимит us/al` / `сдано` (лучший % ≥ порога). Чекбокс, свой %, полоса. Липкая панель: «Все темы», «Снять», «Карточки», «Тест по выбранным».
3. **`build`** (`bd`): длина (`10 / 20 / 40 / все`), распределение (`proportional` / `even` / `weak_first`), таймер (`без ограничения` / `1 мин на вопрос`).
4. **`test`** (`ts`): номер вопроса, тема, счётчик, таймер; точки-навигация; вопрос с `q.photo` и 5 вариантами A–E (перемешка, `1–5`, `←/→`, автопереход 260 мс); «Фото решения»; «Завершить».
5. **`result`** (`rs`): Сдал/Не сдал, балл, %, дельта, разбивка по темам. «Прув решения» (до 6 фото, `none / pending / ok / no`). «Разбор неверных». «Ещё тест», «Карточки по слабой теме».
6. **`cards`** (`cd`): флешкарты, «Повторить» / «Знаю» → `db.flash[uid:tid]`, усиливают вес темы в `weak_first`.
7. **`hist`** (`hs`): таблица попыток (дата, темы, балл, %, время, статус, «Разбор»).
8. **`hwlist`** (`hl`, вкладка «ДЗ»): три секции —
   - **Активные:** название, темы, обратный отсчёт до срока (`dueAt` или личный срок), бейдж «окно просрочки до …» после срока, если оно есть.
   - **Сданные:** `ждёт проверки` / `оценка N` / метка `просрочено`.
   - **Пропущенные:** `0 · не сдано` (окно закрыто).
   - ДЗ с `publishAt > now` ученику не приходят вообще.
9. **`hwdo`** (`hd`, из `hwlist`): персональный вариант (задачи 1..n, опц. картинка); загрузка: фото до 6 (камера, `capture="environment"`) и/или видео ≤ 60 с; если в ДЗ включено «Видео-объяснение» — видео обязательно. Кнопка «Сдать». После закрытия окна загрузка заблокирована: «Сдача закрыта · 0». После закрытия окна (или подтверждения оценки) — показ эталонных решений и вердиктов по задачам.

### Роль `teacher` — вкладки: `Класс`, `Статистика`, `ДЗ`, `Пульт ДЗ`, `Задания`, `Ученики`, `Банк вопросов`
*Над контентом всегда панель фильтра классов (`gs`).*
10. **`klass`** (`kl`): карточки учеников по последней попытке (красные «Не сдал» с флагами). Фильтры, сортировки, пунктир «Не проходил». **+ строка «ДЗ: сдано x/y · ср. N/10 · пропусков k».** «Разбор попытки», «Все попытки».
11. **`heat`** (`ht`): 6 KPI, «Рейтинг», тепловая карта `Ученик × Тема` (лучший %, `used/allowed`, `✓`, строка средних, слабый столбец красным, прочерк ≠ 0%), «По темам», очереди «Нужна попытка» (`+1 попытка`) и «Прувы на проверке», текстовый вердикт по слабой теме.
12. **`tasks`** (`tk`): конструктор назначения тем (темы → кому → попытки `1..9`, по умолч. `2`) + «Прув обязателен / по желанию»; матрица `Ученик × Тема` (`−/+` в шапке → `db.tasks.all`, клик по клетке → `+1` в `byStudent`).
13. **`pupils`** (`pu`): классы (добавить / удалить пустой), добавление ученика, таблица с переводами, прогрессом, карточкой, удалением.
14. **`bank`** (`bk`): слева темы со счётчиками + «Новая тема» (+ поле `Плановая дата`). Справа: **Способ 1** (по одному), **Способ 2** (вставка `текст | A | B | C | D | E | 1..5`), **Способ 3 — импорт КТП**: загрузка файла → Gemini разбирает в строки `дата · тема · часы` → таблица предпросмотра (правка названия, привязка к существующей теме / «новая», снятие строк) → «Применить» (создаёт темы / проставляет `plannedDate`). Список вопросов темы с удалением.
15. **`student`** (`sv`): лента попыток + «Темы за всё время» (от слабых к сильным). **+ колонка «Уровень» (1–10, `−/+`, метка `авто`/`учитель`) и блок «ДЗ»: список сдач с оценками, % выполнения, вовремя/просрочено, разрыв дом/класс.**
16. **`attempt`** (`av`): разбор попытки; «Прув решения» (`proofs[]`, `shots[]`, «Зачесть», «Отклонить и дать попытку» → `+1` по всем темам работы); детальный разбор вопросов.
17. **`hw`** (`hw`, «ДЗ»):
    - **Конструктор:** Шаг 1 темы (подсказка: темы с `plannedDate` на завтра — сверху) → Шаг 2 кому (класс / все классы / ученики) → Шаг 3 шаблон промпта + кол-во задач (`1..10`, по умолч. `5`) + режим сдачи (`фото` / `видео` / `любое`) + чекбокс «Видео-объяснение» → Шаг 4 «Сгенерировать варианты» → предпросмотр по ученикам (уровень ученика рядом с именем; правка текста задачи; «Перегенерировать этому») → Шаг 5 сроки: `publishAt` (по умолч. завтра `08:00`), `dueAt`, `Окно просрочки` (`0` = нет, `12 ч`, `1 день`, `3 дня`, своё) → «Запланировать» / «Сохранить черновик».
    - **Список ДЗ:** `черновик / запланировано / открыто / окно просрочки / закрыто`, счётчик `сдано x/y`, открытие → `hwboard` с фильтром по ДЗ.
    - **Шаблоны промптов:** список, добавить/изменить/удалить; подстановки `{тема} {уровень} {кол-во} {язык}`.
18. **`hwboard`** (`hb`, «Пульт ДЗ»):
    - **KPI:** сдали вовремя %, средняя подтверждённая оценка, не сдали (0), просрочено, ждут проверки, высокий риск фейка.
    - **Фильтры:** период (неделя / месяц / всё), тема, статус.
    - **Матрица `Ученик × ДЗ`** (колонки — ДЗ по дате). Клетка по статусу:
      | Статус | Показ |
      |---|---|
      | `hidden` | прочерк серым (ещё не опубликовано) |
      | `open` | пусто, пунктир |
      | `wait` | `ИИ 7 · ждёт` |
      | `late_wait` | `просрочено · ИИ 7 · ждёт`, красная рамка |
      | `graded` | `7` жирным (+ `просрочено`, если `late`) |
      | `missed_open` | `0 · не сдано`, серый, ещё можно сдать |
      | `missed` | `0 · не сдано`, окно закрыто |
      | `rejected` | `0 · фейк` красным |
      Иконка ⚠ при `risk = high`. Клик → `hwcheck`.
    - **Правая панель (клик по ученику):** уровень по темам (1–10, `−/+`), способность решать (доля `solved` по задачам уровней 1–3 / 4–6 / 7–10), выполнение ДЗ %, вовремя %, средняя оценка и тренд (последние 5), разрыв дом/класс по темам, последние сигналы ИИ, кнопка «Личный срок…».
    - **Очередь «Ждут проверки»** (сначала высокий риск, затем старые) — кнопка «Проверить».
19. **`hwcheck`** (`hc`): слева фото/видео (переключение, увеличение); справа задачи варианта с вердиктом ИИ (`solved / partial / wrong / missing`) и комментарием; блок «Подлинность»: риск + список сигналов с пояснениями. Поле оценки `0..10` предзаполнено `aiGrade`. Кнопки: «Подтвердить», «Фейк — отклонить» (→ `grade 0`, `rejected`), «Пересдать до…» (личный срок + сброс сдачи), «Перепроверить ИИ».

### Роль `owner` — вкладки: `Системы`, `Люди`
20. **`sys`** (`cl`, `dt`): `/api`, «Проверить связь» (показывает `ai: вкл/выкл`), «Выгрузить всё», «Подтянуть», «Работать локально»; `POST /setup`; команды Wrangler (+ `wrangler pages secret put GEMINI_API_KEY` / `GEMINI_MODEL`); предпросмотр SQL; `passThreshold` (70%); дефолты ДЗ (`defaultLateWindowH`, `defaultPublishHour`, `defaultTaskCount`); счётчики и сброс к демо.
21. **`people`** (`pl`): только персонал (`teacher`, `owner`).

*(Нумерация до 21 включает `login`; экранов приложения после входа — 20.)*

---

## 3. МОДЕЛЬ ДАННЫХ И API

### Клиентское состояние `db` (`localStorage['centr.mvp.v4']`, `ver: 5`)
- `topics[]`: `{ id, no, code, title, published, plannedDate?, ktpRowId? }`
- `questions[]`: `{ id, topicId, text, options[5], correct (0..4), photo, source }`
- `groups[]`: `{ id, title }`
- `users[]`: `{ id, role, login, pass, name, groupId, group }`
- `tasks`: `{ all: { [topicId]: limit }, byStudent: { [sid]: { [topicId]: limit } } }`
- `attempts[]`: `{ id, studentId, topicIds[], items[{ qid, given, photo }], raw, max, pct, passed, threshold, delta, startedAt, finishedAt, durationSec, source, breakdown[], flags[], proofs[], proofState, demo? }`
- `flash`: `{ ["sid:tid"]: { known[], repeat[], lastSeenAt } }`
- `settings`: `{ passThreshold (70), touched, maxAttempts (2), proofRequired (false), fixLimits, defaultLateWindowH (0), defaultPublishHour (8), defaultTaskCount (5) }`
- **`levels`**: `{ [sid]: { [tid]: { manual: 1..10 | null, auto: 1..10 | null, at } } }`
- **`prompts[]`**: `{ id, title, text, createdBy, createdAt }`
- **`ktp[]`**: `{ id, fileUrl, fileName, createdAt, state ('draft'|'applied'), rows[{ id, date, title, hours, topicId | null, skip }] }`
- **`homeworks[]`**: `{ id, title, topicIds[], target { groupIds[], studentIds[] }, promptId?, count?, mode ('photo'|'video'|'any'), explainVideo, publishAt, dueAt, lateWindowH, state ('draft'|'scheduled'), createdBy, createdAt, archivedAt?, demo? }` — `target` с обоими пустыми списками = все ученики; ДЗ со сдачами не удаляется, а получает `archivedAt`; `demo` живут только локально.
- **`hwTasks[]`**: `{ id, hwId, studentId | null, topicId, level, n, text, photo?, solution, answer }` — `studentId: null` = общая задача для всех; своя строка ученика (этап C) важнее общей. `solution/answer` ученику не отдаются до закрытия окна или подтверждения оценки. Учитель вводит задачи по одной в строке, ответ — в конце строки после `Ответ:` (или `Жауабы:`).
- **`hwOverrides`**: `{ [hwId]: { [sid]: dueAt } }` — личный срок, приоритет над `homeworks.dueAt`.
- **`hwSubmissions[]`**: `{ id, hwId, studentId, files[{ url, kind ('photo'|'video'), phash?, source? }], submittedAt, late, ai: { state ('none'|'queued'|'done'|'error'), perTask[{ taskId, verdict ('solved'|'partial'|'wrong'|'missing'), note }], score (0..1), aiGrade (0..10), risk ('low'|'mid'|'high'), signals[{ code, note }], model, at }, grade (null|0..10), rejected, archived, manual?, demo?, confirmedBy, confirmedAt }` — `archived` = заменена пересдачей (в истории остаётся), `manual` = оценка учителем без файлов. Действующая сдача = последняя неархивная.

**Производные (не хранятся):**
- `dueOf(hw, sid)` = `hwOverrides[hw.id][sid] ?? hw.dueAt`; `closeOf` = `dueOf + lateWindowH`.
- `hwStatus(hw, sid, now)` ∈ `hidden | open | wait | late_wait | graded | missed_open | missed | rejected`.
- `levelOf(sid, tid)` = `manual ?? auto ?? 5`.
- `levelAuto` = `round(10 × среднее доступных из { bestPct/100, ср. последних 3 подтверждённых grade /10 })`, пересчёт при подтверждении оценки и завершении попытки.
- `hwStats(sid, period)` → `{ assigned, submitted, onTimePct, avgGrade, trend[], missed, late }`.
- `homeGap(sid, tid)` → `true`, если ср. подтверждённая оценка ДЗ по теме ≥ 8 и `topicPct` ≤ 40.

**Коды сигналов подлинности:** `not_handwritten`, `screen_photo`, `printed`, `ai_image`, `variant_mismatch` (числа на фото ≠ варианту ученика), `answer_only` (нет хода решения), `dup_photo` (phash совпал с чужой/прошлой сдачей), `handwriting_diff`, `file_upload` (не с камеры, слабый), `home_gap`.

### REST API (`Authorization: Bearer <token>`, поллинг `15s` кроме активного теста, debounce отправки `800ms`)
- `GET /api/health` → `{ ok: true, ai: bool }`
- `POST /api/setup` → `{ login, pass, title, name }`
- `POST /api/login` → `{ login, pass }` ⇒ `{ token, user }`
- `GET /api/bootstrap` ⇒ `{ topics, questions, groups, users, settings, tasks, attempts, flash, levels, prompts, ktp, homeworks, hwTasks, hwOverrides, hwSubmissions, now }`
  - **Ученику:** только свои `homeworks` с `publishAt ≤ now`, только свои `hwTasks` (без `solution/answer` до `closeOf` или `grade`), свои `hwSubmissions`, свои `levels`; `prompts` и `ktp` не отдаются.
- `PUT /api/bank` (teacher/owner) → `{ topics, questions, groups, users, settings, tasks }`
- `POST /api/attempts` → `{ attempts }`
- `PUT /api/flash` (student) → `{ flash }`
- `POST /api/photo` → `{ dataUrl, kind ('questions'|'answers'|'proofs'|'hw') }` ⇒ `{ url }`
- **`POST /api/upload?kind=hw|ktp`** — сырое тело (`Content-Type` видео/документа), лимиты 25 МБ / 10 МБ ⇒ `{ url }`
- **`PUT /api/hw`** (teacher) → `{ homeworks, hwTasks, hwOverrides, hwSubmissions }` (upsert; ДЗ, которых нет в списке, уходят в архив; из `hwSubmissions` берутся только изменённые клиентом сдачи — оценка, отклонение, архив, ручная оценка без файлов). На этапе C добавятся `prompts, levels`. Клиент пишет `/hw` только после первого чтения из базы, чтобы пустой локальный список не заархивировал задания.
- **`POST /api/ai/generate`** (teacher) → `{ topicId, studentIds[], promptId | promptText, count }` ⇒ `{ tasks[{ studentId, topicId, level, n, text, solution, answer }] }`. Сервер сам берёт `levelOf` и подставляет в шаблон.
- **`POST /api/hw/:id/submit`** (student) → `{ files[] }` ⇒ `{ submission }`. Сервер: отказ при `now > closeOf`; `late = now > dueOf`; считает `dup_photo` по phash.
- **`POST /api/ai/check/:subId`** (student сразу после сдачи / teacher «Перепроверить») ⇒ `{ ai }`. Сервер отдаёт Gemini: файлы, тексты задач варианта, эталоны, ответы → JSON `perTask, score, risk, signals`; `aiGrade = round(score × 10)`.
- ~~`POST /api/hw/grade`~~ — оценки уходят через `PUT /api/hw` (`hwSubmissions`). Пересчёт `levels.auto` — этап C.
- **`POST /api/ktp/import`** (teacher) → `{ url }` ⇒ `{ ktp }` (state `draft`).
- **`POST /api/ktp/:id/apply`** (teacher) → `{ rows }` ⇒ `{ topics, ktp }`.

### SQL-схема (PostgreSQL — `schema.sql`)
- **Таблицы (рабочая схема `deploy/schema.sql`):** `centers`, `groups`, `app_users`, `topics`, `questions`, `center_settings`, `attempts`, `attempt_items`, `attempt_proofs`, `flashcards`, `audit_log`,
  **этап A (есть):** `homeworks` (`target jsonb`, `archived_at`), `homework_tasks`, `homework_overrides`, `homework_submissions` (`ai jsonb`, `archived`), `submission_files`;
  **позже:** `student_topic_level`, `prompt_templates` (C), `ktp_imports`, `ktp_rows`, `topics.planned_date` (D), `ai_checks`, `submission_files.phash/source` (B).
- **Вьюхи:** `v_student_topic`, `v_group_topic`, `v_last_attempt`, **`v_hw_status`** (статус `ДЗ × ученик` по `now()`), **`v_student_hw`** (выполнение %, вовремя %, ср. подтверждённая оценка).
- **RLS:** ученик видит темы центра и свои попытки; `correct_index` — после завершения попытки; **свои ДЗ только после `publish_at`; `solution/answer` — после закрытия окна или подтверждения; свои сдачи; чужие сдачи и phash — никогда.**

---

## 4. КАРТА КЛЮЧЕВЫХ МЕТОДОВ В `DZHUB - приложение.dc.html`
- **Жизненный цикл и БД:** `boot()`, `migrate(db)` (v4→v5), `save()`, `patch(fn)`, `seed()`, `componentDidMount()` (таймер теста, поллинг 15с, тик дедлайнов 60с, хоткеи `1–5`/`←`/`→` только в `test`).
- **Синхронизация:** `cloudBoot()`, `apiReq()`, `probeServer()`, `cloudConnect()`, `cloudSetup()`, `cloudOff()`, `cloudPull()`, `cloudPush()`, `cloudFlush()`, `bankPayload()`, **`hwPayload()`**, `cloudVals()`.
- **Подсчёт и флаги:** `threshold()`, `makeAttempt()` (`too_fast`, `narrow_scope`), `studentAttempts()`, `topicPct()`, `bestPct()`, `topicDone()`.
- **Назначения и лимиты:** `allowed()`, `used()`, `canTake()`, `assignApply(remove)`, `grant()`, `grantAll()`.
- **Прувы и фото:** `addProof()`, `dropProof()`, `judgeProof()`, `downscale(file)`, `pickPhoto()`, **`phash(img)`** (dHash 8×8 до сжатия), **`uploadRaw(file, kind)`**.
- **Классы и люди:** `classStudents()`, `addGroup()`, `delGroup()`, `moveStudent()`, `addUser(role)`, `delUser()`.
- **Тест, банк, карточки:** `buildRun()`, `answer(oi)`, `move(d)`, `finishTest()`, `addTopic()`, `saveQuestion()`, `parsePaste(commit)`, `delQuestion()`, `markCard(kind)`.
- **Уровни:** `levelOf(db, sid, tid)`, `levelAuto(db, sid, tid)`, `setLevel(sid, tid, v)`.
- **ДЗ (учитель, этап A — есть):** `emptyHwForm()`, `hwFormSet()`, `hwParseTasks()`, `hwSave(asDraft)`, `hwEdit(id)`, `hwRemove(id)`, `hwOpenCheck(hwId, sid, back)`, `hwSetGrade(hwId, sid, g)`, `hwReject(hwId, sid)`, `hwRetry(hwId, sid, until)`. Этап C: `hwGenerate()`, `hwRegenOne(sid)`, `promptSave()`, `promptDel()`.
- **ДЗ (ученик, есть):** `hwAddPhotos(e)`, `hwAddVideo(e)` (проверка типа, 25 МБ, длительности ≤ 60 с), `videoDuration(f)`, `hwDropFile(i)`, `hwSubmit()`, `uploadPhoto(f, kind, strict)`.
- **ИИ (этап B):** `aiCheck(subId)`, `phash(img)`, `homeGap()` (в пульте уже есть подсказка «дома ≥ 8, в тесте ≤ 40%»).
- **Сроки и аналитика (есть):** `nowMs()` (серверное время через `_skew`), `hwList()`, `hwById()`, `isTarget()`, `hwStudents()`, `dueOf()`, `closeOf()`, `hwSub()`, `hwStatus()`, `hwMark()`, `hwTasksFor()`, `hwPhase()`, `hwMeta()`, `hwStats()`, `hwLine()`, `hwCore()`, `markBg()/markFg()`.
- **Демо:** `seedHw(db)` (4 демо-ДЗ, вызывается из `migrate`, если в базе браузера ещё нет `homeworks`), `demoSheet(n)` (SVG «тетрадь»).
- **КТП:** `ktpUpload()`, `ktpEditRow()`, `ktpApply()`.
- **Рендер:** `renderVals()` — `lg, cl, me, tabs, scr, gs, tp, bd, ts, rs, cd, hs, kl, ht, tk, pu, pl, sv, av, bk, dt, hw, hb, hc, hl, hd`.

---

## 5. ЖЁСТКИЕ БИЗНЕС-ПРАВИЛА И РАСХОЖДЕНИЯ С ПЛАНОМ V2
### Жёсткие правила
1. Вопрос без `topic_id` сохранить нельзя.
2. `pass_threshold` копируется в попытку и ретроспективно не меняется.
3. Тему/вопрос/ДЗ с историей ответов или сдач физически не удаляем — только `archived_at`.
4. Аномалии (`too_fast`, `narrow_scope`, все сигналы подлинности ДЗ) не блокируют сохранение — только флаги на карточке.
5. Ученик видит верные ответы теста только после завершения попытки; неназначенную тему или тему с исчерпанным лимитом начать нельзя.
6. При `proofRequired === true` тест не завершить без хотя бы одного фото решения.
7. **Не в MVP:** ИИ-генерация вопросов в банк A–E, вложенные подтемы, кабинет родителя, оплаты, расписание уроков, прокторинг, мобильное приложение, генерация уроков/КСП. *(Импорт КТП для тем и ИИ-генерация задач ДЗ — в MVP.)*
8. ДЗ невидимо ученику до `publishAt`; эталоны — только после закрытия окна или подтверждения оценки.
9. Шкала оценки ДЗ — **0–10**. `aiGrade` — только предложение; в аналитику, уровень и средние идёт **только `grade`, подтверждённый учителем**.
10. Нет сдачи после срока → автоматически отображается **`0 · не сдано`** (подтверждение не нужно). Сдача в окне просрочки → `late = true`, статус «просрочено», обычная проверка; автоштрафа за просрочку нет. После закрытия окна загрузка заблокирована; 0 меняет только учитель (личный срок или ручная оценка). `lateWindowH = 0` → окна нет.
11. ИИ не наказывает: риск фейка — флаг с причинами; «Фейк — отклонить» делает только учитель (`grade 0`, `rejected`).
12. Ключ Gemini — только на сервере; фото/видео детей — только платный тариф API.
13. Статусы по срокам считаются при чтении (cron отсутствует), время — серверное (`now` из `bootstrap`).

### Исправлено попутно (этап A)
- Попытки из `/bootstrap` приходили без `breakdown`, `flags`, `durationSec` → аналитика падала в рабочем режиме. `migrate()` теперь достраивает их, сервер отдаёт `durationSec` и пишет `dur || durationSec`.

### Отличия кода от «Плана v2»
- **Вопрос теста:** строго 5 вариантов A–E, 1 верный, 1 балл (в v2 — до 7, множественный выбор, частичный балл). Задачи ДЗ — открытые (решение на бумаге), это отдельная сущность, не `questions`.
- **Демо-темы:** в `seed()` 6 тем (`01, 02, 03, 04, 05, 07`), в v2 — 12.
- **Массовый перенос вопросов между темами** (способ 3 из v2) не реализован; «Способ 3» в `bank` теперь — импорт КТП.
- **Сверх v2, уже в коде:** назначения и лимиты (`tasks`), прувы и модерация, `pupils`, `sys`/`people`, синк Neon+R2+Pages.
- **Сверх v2, v5 (в работе):** ДЗ, уровни, Gemini-генерация и проверка, антифейк, пульт ДЗ, импорт КТП.

---

## 6. ЭТАПЫ ВНЕДРЕНИЯ (ФАЗА 2 — по одному этапу за сессию)
- **A. ДЗ без ИИ — ✅ СДЕЛАНО:** схема ДЗ, `homeworks/hwTasks` (задачи вручную), `publishAt/dueAt/lateWindowH`, личные сроки, сдача фото/видео, статусы и `0 · не сдано`, ручная оценка, `hwboard`, `hwlist`, `hwdo`, `hwcheck` (без блока ИИ), строки ДЗ в `klass`/`student`.
- **B. ИИ-проверка:** Gemini-клиент в `_worker.js`, `/api/ai/check`, `ai_checks`, phash и `dup_photo`, блок «Подлинность», очередь по риску, `home_gap`.
- **C. Уровни и генерация:** `student_topic_level`, `levelAuto`, `−/+` уровня, шаблоны промптов, `/api/ai/generate`, предпросмотр и перегенерация вариантов.
- **D. Импорт КТП:** `/api/upload?kind=ktp`, `/api/ktp/*`, «Способ 3» в `bank`, `plannedDate`, подсказка тем на завтра в конструкторе ДЗ.

---
---

# БЛОК 2. ТЗ-ДЕЛЬТА («Было → Стало»)

## `deploy/schema.sql`
| Узел | Было | Стало | Этап |
|---|---|---|---|
| `topics` | без даты | `+ planned_date date`, `+ ktp_row_id` | D |
| ДЗ | — | `homeworks` (кому — `target jsonb`, отдельной `homework_targets` нет), `homework_tasks`, `homework_overrides`, `homework_submissions`, `submission_files` | A ✅ |
| ИИ | — | `ai_checks`; в `submission_files` `phash`, `source` | B |
| Уровни/промпты | — | `student_topic_level`, `prompt_templates` | C |
| КТП | — | `ktp_imports`, `ktp_rows` | D |
| Вьюхи | 3 | `+ v_hw_status`, `+ v_student_hw` | A |
| RLS | тесты | + правила ДЗ (publish_at, эталоны после закрытия, только свои сдачи) | A |

## `deploy/public/_worker.js`
| Узел | Было | Стало | Этап |
|---|---|---|---|
| `GET /health` | `{ ok }` | `{ ok, ai: !!env.GEMINI_API_KEY }` | B |
| `GET /bootstrap` | 8 коллекций | + `levels, prompts, ktp, homeworks, hwTasks, hwOverrides, hwSubmissions, now`; серверная фильтрация для ученика | A (+C, D) |
| `POST /photo` | kinds: questions/answers/proofs | + `hw` | A |
| `POST /upload` | — | сырое тело, `kind=hw` (видео ≤25 МБ) / `ktp` (≤10 МБ) | A / D |
| `PUT /hw` | — | upsert ДЗ, задач, личных сроков (+ prompts, levels на C) | A |
| `POST /hw/:id/submit` | — | проверка окна, `late`, запись файлов | A |
| `POST /hw/grade` | — | подтверждение/отклонение, пересчёт уровня (C) | A |
| `gemini()` | — | хелпер: inline ≤20 МБ / File API, `responseSchema`, модель из `env.GEMINI_MODEL` | B |
| `POST /ai/check/:subId` | — | вердикты, score, risk, signals, phash-сравнение | B |
| `POST /ai/generate` | — | шаблон + `levelOf` → JSON задач | C |
| `POST /ktp/import`, `/ktp/:id/apply` | — | парсинг КТП, создание тем | D |

## `DZHUB - приложение.dc.html`
| Узел | Было | Стало | Этап |
|---|---|---|---|
| `migrate(db)` | v4 | `ver: 5`; добавить `levels, prompts, ktp, homeworks, hwTasks, hwOverrides, hwSubmissions`, новые `settings` по умолчанию | A |
| `seed()` | 6 тем, попытки | + 1 промпт, 2 демо-ДЗ для `11 А` (одно открыто, одно с окном просрочки), несколько сдач в разных статусах, уровни | A |
| вкладки student | Темы, Карточки, История | Темы, **ДЗ**, Карточки, История | A |
| вкладки teacher | 5 | + **ДЗ**, **Пульт ДЗ** (после «Статистика») | A |
| `state.screen` | 15 | + `hw, hwboard, hwcheck, hwlist, hwdo` | A |
| `componentDidMount` | таймер, поллинг | + тик 60с для статусов/отсчётов; хоткеи только в `test` | A |
| методы ДЗ | — | `dueOf, closeOf, hwStatus, hwStats, hwNew, hwEditTask, hwSchedule, hwExtend, hwOpen, hwPick, hwDrop, hwSubmit, hwGrade, hwReject, uploadRaw, hwPayload` | A |
| методы ИИ | — | `aiCheck, phash, homeGap` | B |
| методы уровней | — | `levelOf, levelAuto, setLevel, hwGenerate, hwRegenOne, promptSave, promptDel` | C |
| методы КТП | — | `ktpUpload, ktpEditRow, ktpApply` | D |
| `renderVals()` | 21 vm | + `hw, hb, hc, hl, hd`; все тексты/классы статусов клеток считаются здесь | A–D |
| `klass` (`kl`) | карточка по попытке | + строка «ДЗ: x/y · ср. N/10 · пропусков k» | A |
| `student` (`sv`) | попытки + темы | + колонка «Уровень» (C), блок «ДЗ» (A), разрыв дом/класс (B) | A–C |
| `bank` (`bk`) | Способы 1–2 | + поле «Плановая дата» у темы, Способ 3 «Импорт КТП» | D |
| `sys` (`cl`, `dt`) | api, порог | + статус `ai`, команды секретов Gemini, дефолты ДЗ | B |
| автономный режим | всё локально | ДЗ локально; генерация/ИИ/КТП неактивны «Нужен сервер» | A |

## Деплой
- `wrangler pages secret put GEMINI_API_KEY` и `GEMINI_MODEL` (этап B).
- Миграция Neon: прогнать новый `schema.sql` (только `CREATE ... IF NOT EXISTS` / `ALTER ... ADD COLUMN IF NOT EXISTS`).
