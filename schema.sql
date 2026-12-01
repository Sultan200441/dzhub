-- ЦЕНТР · MVP · схема данных
-- PostgreSQL 15+ / Supabase. Фото — в Supabase Storage, в базе только путь.
-- Один центр = один tenant (center_id есть везде, чтобы потом не мигрировать).

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ─────────────────────────────────────────────────────────── справочники

create type user_role   as enum ('owner', 'teacher', 'student');
create type attempt_state as enum ('in_progress', 'finished', 'disputed');
create type score_source as enum ('online', 'photo');
create type split_mode  as enum ('proportional', 'even', 'weak_first');

create table centers (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  subject       text not null default 'math_method',
  pass_threshold smallint not null default 70 check (pass_threshold between 1 and 100),
  created_at    timestamptz not null default now()
);

create table groups (                          -- класс / поток
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references centers on delete cascade,
  title      text not null,                    -- '11 А'
  archived_at timestamptz,
  unique (center_id, title)
);

-- Логин без почты. В Supabase Auth заводим синтетический email login@centr.local,
-- пароль хранит сам Auth; здесь — только профиль и роль.
create table app_users (
  id         uuid primary key default gen_random_uuid(),  -- = auth.users.id
  center_id  uuid not null references centers on delete cascade,
  role       user_role not null,
  login      citext not null,
  full_name  text not null,
  group_id   uuid references groups on delete set null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (center_id, login)
);
create index on app_users (center_id, role);

-- ─────────────────────────────────────────────────────────── банк вопросов

create table topics (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references centers on delete cascade,
  no          smallint not null,               -- 1..N, порядок показа
  code        text,                            -- 'MM-03'
  title       text not null,
  published   boolean not null default true,
  archived_at timestamptz,                     -- удаления нет, только архив
  created_at  timestamptz not null default now(),
  unique (center_id, no)
);

-- MVP: ровно 5 вариантов, ровно один верный.
-- options — jsonb-массив строк, correct_index — 0-based.
-- Когда понадобится разбор дистракторов по id — вынести в question_options.
create table questions (
  id            uuid primary key default gen_random_uuid(),
  topic_id      uuid not null references topics on delete restrict,
  text          text not null,
  options       jsonb not null,
  correct_index smallint not null check (correct_index between 0 and 4),
  photo_path    text,                          -- storage: questions/<id>.jpg
  difficulty    text not null default 'base',
  source        text not null default 'manual',-- manual | paste | import
  created_by    uuid references app_users on delete set null,
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint options_five check (jsonb_array_length(options) = 5)
);
create index on questions (topic_id) where archived_at is null;

-- ─────────────────────────────────────────────────────────── прохождение

create table test_runs (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null references centers on delete cascade,
  student_id    uuid not null references app_users on delete cascade,
  topic_ids     uuid[] not null check (array_length(topic_ids, 1) > 0),
  item_count    smallint not null,
  split         split_mode not null default 'proportional',
  shuffle_options boolean not null default true,
  time_limit_min smallint,
  started_at    timestamptz not null default now()
);

create table attempts (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid references test_runs on delete set null,
  center_id      uuid not null references centers on delete cascade,
  student_id     uuid not null references app_users on delete cascade,
  group_id       uuid references groups on delete set null,
  state          attempt_state not null default 'in_progress',
  score_raw      smallint not null default 0,
  score_max      smallint not null default 0,
  score_pct      smallint not null default 0,
  delta_pct      smallint,                     -- разница с прошлой попыткой
  passed         boolean,
  pass_threshold smallint not null,            -- копия порога на момент сдачи
  duration_sec   integer,
  score_source   score_source not null default 'online',
  photo_path     text,                         -- фото работы, если бумага
  flags          text[] not null default '{}', -- too_fast | narrow_scope | ...
  note           text,
  finished_at    timestamptz
);
create index on attempts (student_id, finished_at desc);
create index on attempts (center_id, finished_at desc);

create table attempt_answers (
  attempt_id   uuid not null references attempts on delete cascade,
  question_id  uuid not null references questions on delete restrict,
  topic_id     uuid not null references topics on delete restrict,
  given_index  smallint,                       -- null = не ответил
  is_correct   boolean not null default false,
  score        smallint not null default 0,
  photo_path   text,                           -- фото решения ученика
  answered_at  timestamptz,
  primary key (attempt_id, question_id)
);
create index on attempt_answers (topic_id);

-- Разбивка по темам считается один раз при завершении попытки:
-- карточка учителя не должна пересчитывать её на каждом открытии.
create table attempt_topics (
  attempt_id uuid not null references attempts on delete cascade,
  topic_id   uuid not null references topics on delete restrict,
  asked      smallint not null,
  score      smallint not null,
  max        smallint not null,
  pct        smallint not null,
  primary key (attempt_id, topic_id)
);

create table flashcard_progress (
  student_id   uuid not null references app_users on delete cascade,
  topic_id     uuid not null references topics on delete cascade,
  known_ids    uuid[] not null default '{}',
  repeat_ids   uuid[] not null default '{}',
  streak_days  smallint not null default 0,
  last_seen_at timestamptz,
  primary key (student_id, topic_id)
);

create table audit_log (
  id        bigserial primary key,
  center_id uuid not null references centers on delete cascade,
  actor_id  uuid references app_users on delete set null,
  action    text not null,                     -- question.create | question.topic.move | ...
  entity_id uuid,
  before    jsonb,
  after     jsonb,
  at        timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────── чтение

-- процент ученика по теме за всё время (источник карточек и «добить слабые»)
create view v_student_topic as
select a.student_id, t.topic_id,
       sum(t.asked)::int as asked,
       round(100.0 * sum(t.score) / nullif(sum(t.max), 0))::int as pct
from attempt_topics t
join attempts a on a.id = t.attempt_id and a.state = 'finished'
group by a.student_id, t.topic_id;

-- тепловая карта класса: ученик × тема + средняя по теме
create view v_group_topic as
select u.group_id, s.topic_id,
       round(avg(s.pct))::int as avg_pct,
       count(*) filter (where s.pct < 50)::int as weak_n
from v_student_topic s
join app_users u on u.id = s.student_id
group by u.group_id, s.topic_id;

-- последняя попытка ученика — то, из чего собрана карточка на экране «Класс»
create view v_last_attempt as
select distinct on (student_id) *
from attempts where state = 'finished'
order by student_id, finished_at desc;

-- ─────────────────────────────────────────────────────────── доступ (RLS)

alter table topics            enable row level security;
alter table questions         enable row level security;
alter table attempts          enable row level security;
alter table attempt_answers   enable row level security;
alter table attempt_topics    enable row level security;
alter table flashcard_progress enable row level security;

create or replace function me() returns app_users language sql stable as
$$ select * from app_users where id = auth.uid() $$;

-- ученик видит опубликованные темы своего центра
create policy topics_read on topics for select
  using (center_id = (select center_id from me()));

-- вопросы: учитель видит всё, ученик — только текст без correct_index
-- (в API отдаём через RPC-функцию, которая вырезает correct_index до завершения попытки)
create policy questions_teacher on questions for all
  using ((select role from me()) in ('teacher','owner')
         and topic_id in (select id from topics where center_id = (select center_id from me())));

create policy attempts_own on attempts for select
  using (student_id = auth.uid()
         or (select role from me()) in ('teacher','owner'));
create policy attempts_insert on attempts for insert
  with check (student_id = auth.uid());

-- ─────────────────────────────────────────────────────────── фото

-- Supabase Storage, два приватных бакета, доступ по signed URL:
--   questions/<question_id>.jpg   — картинка к вопросу (учитель)
--   answers/<attempt_id>/<question_id>.jpg — фото решения (ученик)
-- В базе только *_path. Ограничения на клиенте: сжатие до 760px, jpeg q72,
-- не больше 300 КБ на файл. Никогда не храним base64 в таблицах.

-- ─────────────────────────────────────────────────────────── seed

insert into centers (id, title) values
  ('11111111-1111-1111-1111-111111111111', 'Центр подготовки · математика');

insert into groups (center_id, title) values
  ('11111111-1111-1111-1111-111111111111', '11 А'),
  ('11111111-1111-1111-1111-111111111111', '11 Б');

insert into topics (center_id, no, code, title) values
  ('11111111-1111-1111-1111-111111111111', 1,  'MM-01', 'Әдістеме ғылымы: пән, міндеттері, әдістемелік жүйе'),
  ('11111111-1111-1111-1111-111111111111', 2,  'MM-02', 'Дидактикалық қағидалар мен оқыту әдістері'),
  ('11111111-1111-1111-1111-111111111111', 3,  'MM-03', 'Таным әдістері: анализ, синтез, индукция, дедукция'),
  ('11111111-1111-1111-1111-111111111111', 4,  'MM-04', 'Математикалық ұғымдар, анықтамалар, жіктеу'),
  ('11111111-1111-1111-1111-111111111111', 5,  'MM-05', 'Математикалық сөйлемдер: аксиома, теорема, пайым'),
  ('11111111-1111-1111-1111-111111111111', 7,  'MM-07', 'Есептер: жіктелуі, шешу кезеңдері');

-- пример вопроса (0-based correct_index; в старом файле банка индексы 1-based —
-- мигрировать один раз: update questions set correct_index = correct_index - 1)
insert into questions (topic_id, text, options, correct_index, source)
select id,
  'Математиканы оқыту әдістемесінің зерттеу нысаны:',
  '["математиканы оқыту процесі","математиканың аксиомалық құрылымы","оқушының жас физиологиясы","мектеп әкімшілігінің құжаттары","информатика курсының мазмұны"]'::jsonb,
  0, 'manual'
from topics where no = 1 and center_id = '11111111-1111-1111-1111-111111111111';
