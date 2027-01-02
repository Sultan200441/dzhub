-- DZHUB · рабочая схема · Neon (PostgreSQL 17)
-- Запускается один раз в Neon SQL Editor. Идемпотентна: можно прогнать повторно.
-- Идентификаторы — text: приложение генерирует их само (top_01, qst_1100, att_x9f2),
-- поэтому база принимает их как есть, без перемапливания на uuid.

create extension if not exists citext;

do $$ begin
  create type user_role as enum ('owner','teacher','student');
exception when duplicate_object then null; end $$;

do $$ begin
  create type score_source as enum ('online','photo');
exception when duplicate_object then null; end $$;

do $$ begin
  create type proof_state as enum ('none','pending','ok','no');
exception when duplicate_object then null; end $$;

create table if not exists centers (
  id         text primary key,
  title      text not null,
  created_at timestamptz not null default now()
);

create table if not exists groups (
  id        text primary key,
  center_id text not null references centers on delete cascade,
  title     text not null,
  unique (center_id, title)
);

create table if not exists app_users (
  id            text primary key,
  center_id     text not null references centers on delete cascade,
  role          user_role not null,
  login         citext not null,
  full_name     text not null,
  group_id      text references groups on delete set null,
  password_hash text not null,           -- pbkdf2-sha256$<iter>$<salt>$<hash>, никогда не отдаётся клиенту
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (center_id, login)
);
create index if not exists app_users_role_idx on app_users (center_id, role) where active;

create table if not exists topics (
  id          text primary key,
  center_id   text not null references centers on delete cascade,
  no          smallint not null,
  code        text,
  title       text not null,
  published   boolean not null default true,
  archived_at timestamptz,                -- удаления нет, только архив
  created_at  timestamptz not null default now()
);
create index if not exists topics_live_idx on topics (center_id, no) where archived_at is null;

-- видео к теме: отдельно от topics, чтобы синк тем его не затирал
create table if not exists topic_videos (
  topic_id   text primary key references topics on delete cascade,
  url        text not null,
  updated_at timestamptz not null default now()
);

create table if not exists questions (
  id            text primary key,
  topic_id      text not null references topics on delete restrict,
  text          text not null,
  options       jsonb not null,
  correct_index smallint not null check (correct_index between 0 and 4),
  photo_url     text,                     -- /api/photo/questions/<key>.jpg
  source        text not null default 'manual',
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint options_five check (jsonb_array_length(options) = 5)
);
create index if not exists questions_live_idx on questions (topic_id) where archived_at is null;

-- настройки центра и лимиты попыток по темам (общие и персональные)
create table if not exists center_settings (
  center_id  text primary key references centers on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  tasks      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists attempts (
  id             text primary key,
  center_id      text not null references centers on delete cascade,
  student_id     text not null references app_users on delete cascade,
  group_id       text references groups on delete set null,
  topic_ids      text[] not null,
  score_raw      smallint not null default 0,
  score_max      smallint not null default 0,
  score_pct      smallint not null default 0,
  delta_pct      smallint,
  passed         boolean,
  pass_threshold smallint not null,       -- копия порога на момент сдачи
  duration_sec   integer,
  score_source   score_source not null default 'online',
  proof_state    proof_state not null default 'none',
  note           text,
  demo           boolean not null default false,
  started_at     timestamptz,
  finished_at    timestamptz not null default now()
);
create index if not exists attempts_student_idx on attempts (student_id, finished_at desc);
create index if not exists attempts_center_idx  on attempts (center_id, finished_at desc);

create table if not exists attempt_items (
  attempt_id  text not null references attempts on delete cascade,
  ord         smallint not null,
  question_id text not null,
  given_index smallint,                   -- -1 / null = не ответил
  is_correct  boolean not null default false,
  photo_url   text,
  primary key (attempt_id, ord)
);
create index if not exists attempt_items_q_idx on attempt_items (question_id);

create table if not exists attempt_proofs (
  attempt_id text not null references attempts on delete cascade,
  ord        smallint not null,
  photo_url  text not null,
  primary key (attempt_id, ord)
);

create table if not exists flashcards (
  student_id text not null references app_users on delete cascade,
  key        text not null,               -- '<student>:<topic>'
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (student_id, key)
);

create table if not exists audit_log (
  id        bigserial primary key,
  center_id text not null references centers on delete cascade,
  actor_id  text,
  action    text not null,
  payload   jsonb,
  at        timestamptz not null default now()
);
create index if not exists audit_at_idx on audit_log (center_id, at desc);

-- ─────────────────────────────────────────── домашние задания (этап A)
-- Сроки считаются при чтении: у Pages Functions нет cron.
-- Срок ученика = homework_overrides.due_at ?? homeworks.due_at; закрытие = срок + late_window_h.

create table if not exists homeworks (
  id            text primary key,
  center_id     text not null references centers on delete cascade,
  title         text not null,
  topic_ids     text[] not null default '{}',
  target        jsonb not null default '{"groupIds":[],"studentIds":[]}'::jsonb, -- оба пустые = все ученики
  mode          text not null default 'photo' check (mode in ('photo','video','any')),
  explain_video boolean not null default false,
  publish_at    timestamptz not null,
  due_at        timestamptz not null,
  late_window_h integer not null default 0 check (late_window_h >= 0),
  state         text not null default 'scheduled' check (state in ('draft','scheduled')),
  created_by    text,
  created_at    timestamptz not null default now(),
  archived_at   timestamptz                -- удаления нет, только архив
);
create index if not exists homeworks_center_idx on homeworks (center_id, due_at) where archived_at is null;

-- задачи ДЗ: student_id null = общая для всех; своя строка ученика (этап C) важнее общей
create table if not exists homework_tasks (
  id         text primary key,
  hw_id      text not null references homeworks on delete cascade,
  student_id text references app_users on delete cascade,
  topic_id   text,
  n          smallint not null,
  text       text not null,
  answer     text,                         -- ученику только когда сдали все или закрылось окно
  solution   text,
  level      smallint
);
-- тест: options — 5 вариантов, correct — индекс верного с нуля, answer — его буква (А–Д),
-- traps — [{"option":2,"title":"забыл знак"}]; рисунок: image — data:image/…;base64, image_key — 24 hex для /api/task-image/<key>
alter table homework_tasks add column if not exists options jsonb;
alter table homework_tasks add column if not exists correct smallint;
alter table homework_tasks add column if not exists traps jsonb;
alter table homework_tasks add column if not exists image_key text;
alter table homework_tasks add column if not exists image text;
create index if not exists homework_tasks_hw_idx on homework_tasks (hw_id, student_id, n);

-- личный срок ученика («Пересдать до…»)
create table if not exists homework_overrides (
  hw_id      text not null references homeworks on delete cascade,
  student_id text not null references app_users on delete cascade,
  due_at     timestamptz not null,
  primary key (hw_id, student_id)
);

create table if not exists homework_submissions (
  id           text primary key,
  hw_id        text not null references homeworks on delete cascade,
  student_id   text not null references app_users on delete cascade,
  submitted_at timestamptz not null default now(),
  late         boolean not null default false,
  grade        smallint check (grade between 0 and 10),  -- null = ждёт подтверждения учителя
  rejected     boolean not null default false,             -- «Фейк — отклонить»
  archived     boolean not null default false,             -- заменена пересдачей
  ai           jsonb not null default '{"state":"none"}'::jsonb,
  confirmed_by text,
  confirmed_at timestamptz
);
-- ответы ученика по задачам: {"<id задачи>": "x = 2"}; фото решения лежат отдельно, в submission_files
alter table homework_submissions add column if not exists answers jsonb;
create index if not exists homework_sub_idx on homework_submissions (hw_id, student_id, submitted_at desc);

create table if not exists submission_files (
  submission_id text not null references homework_submissions on delete cascade,
  ord           smallint not null,
  url           text not null,              -- /api/photo/hw/<key>
  kind          text not null check (kind in ('photo','video')),
  primary key (submission_id, ord)
);

-- ─────────────────────────────────────────── чтение (отчёты)

-- процент ученика по теме за всё время
create or replace view v_student_topic as
select a.student_id,
       q.topic_id,
       count(*)::int                                             as asked,
       count(*) filter (where i.is_correct)::int                  as correct,
       round(100.0 * count(*) filter (where i.is_correct) / count(*))::int as pct
from attempt_items i
join attempts  a on a.id = i.attempt_id
join questions q on q.id = i.question_id
group by a.student_id, q.topic_id;

-- тепловая карта класса
create or replace view v_group_topic as
select u.group_id, s.topic_id,
       round(avg(s.pct))::int                        as avg_pct,
       count(*) filter (where s.pct < 50)::int       as weak_n,
       count(*)::int                                 as students
from v_student_topic s
join app_users u on u.id = s.student_id
group by u.group_id, s.topic_id;

-- последняя сдача каждого ученика
create or replace view v_last_attempt as
select distinct on (student_id) *
from attempts
order by student_id, finished_at desc;

-- статус ДЗ × ученик на текущий момент (0 за несдачу ставится здесь, без cron)
create or replace view v_hw_status as
with pairs as (
  select h.id as hw_id, h.center_id, h.title, h.publish_at, h.late_window_h,
         u.id as student_id, u.group_id,
         coalesce(o.due_at, h.due_at) as due_at
  from homeworks h
  join app_users u on u.center_id = h.center_id and u.role = 'student' and u.active
  left join homework_overrides o on o.hw_id = h.id and o.student_id = u.id
  where h.archived_at is null and h.state = 'scheduled'
    and (
      (jsonb_array_length(h.target->'groupIds') = 0 and jsonb_array_length(h.target->'studentIds') = 0)
      or (h.target->'groupIds') ? u.group_id
      or (h.target->'studentIds') ? u.id
    )
), last_sub as (
  select distinct on (hw_id, student_id) *
  from homework_submissions where not archived
  order by hw_id, student_id, submitted_at desc
)
select p.*, s.id as submission_id, s.submitted_at, s.late, s.grade, s.rejected,
  case
    when now() < p.publish_at                                     then 'hidden'
    when s.rejected                                               then 'rejected'
    when s.grade is not null                                      then 'graded'
    when s.id is not null and s.late                              then 'late_wait'
    when s.id is not null                                         then 'wait'
    when now() <= p.due_at                                        then 'open'
    when now() <= p.due_at + make_interval(hours => p.late_window_h) then 'missed_open'
    else 'missed'
  end as status,
  case
    when s.rejected then 0
    when s.grade is not null then s.grade
    when s.id is null and now() > p.due_at then 0
  end as mark
from pairs p
left join last_sub s on s.hw_id = p.hw_id and s.student_id = p.student_id;

-- сводка по ученику: выполнение, вовремя, средняя итоговая оценка (с нулями за несдачу)
create or replace view v_student_hw as
select student_id,
       count(*) filter (where status <> 'hidden')::int                                  as assigned,
       count(*) filter (where submission_id is not null)::int                           as submitted,
       count(*) filter (where submission_id is not null and not late)::int              as on_time,
       count(*) filter (where status in ('missed','missed_open'))::int                  as missed,
       round(avg(mark) filter (where mark is not null), 1)                              as avg_mark
from v_hw_status
group by student_id;
