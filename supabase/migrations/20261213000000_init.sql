-- SwipeApply: initial schema (Phase 0)
-- Run with `supabase db push`, or paste into the Supabase SQL editor.

create extension if not exists vector;

-- ---------------------------------------------------------------- enums
create type ats_kind as enum ('greenhouse', 'lever', 'ashby');
create type job_level as enum ('internship', 'new_grad');
create type swipe_dir as enum ('left', 'right', 'up');
create type app_status as enum (
  'queued',      -- swiped right, waiting for a worker
  'tailoring',   -- AI is tailoring resume / answers
  'ready',       -- tailored, waiting to submit
  'submitting',
  'applied',
  'needs_user',  -- guided apply: user must finish in the in-app browser
  'viewed', 'interview', 'offer', 'rejected',
  'failed'
);
create type plan_kind as enum ('free', 'pro');

-- ---------------------------------------------------------------- users
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  grad_year int,
  degree text,
  majors text[] not null default '{}',
  skills text[] not null default '{}',
  locations text[] not null default '{}',
  remote_ok boolean not null default true,
  needs_sponsorship boolean,
  job_levels job_level[] not null default '{internship,new_grad}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  storage_path text not null,           -- resumes/<user_id>/<file>.pdf
  parsed jsonb,                         -- structured resume from the parser
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index resumes_one_primary on resumes (user_id) where is_primary;

-- Standard screening answers, entered once and reused for every application.
create table answers_bank (
  user_id uuid not null references auth.users on delete cascade,
  question_key text not null,           -- e.g. 'work_authorization', 'start_date'
  answer text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, question_key)
);

create table subscriptions (
  user_id uuid primary key references auth.users on delete cascade,
  plan plan_kind not null default 'free',
  daily_apply_limit int not null default 5,
  provider text,                        -- 'revenuecat' | 'stripe' (later)
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- jobs
create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  ats ats_kind not null,
  board_token text not null,
  active boolean not null default true,
  last_ingested_at timestamptz,
  unique (ats, board_token)
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  company_name text not null,
  ats ats_kind not null,
  external_id text not null,
  title text not null,
  level job_level not null,
  location text,
  remote boolean not null default false,
  description text,
  apply_url text not null,
  grad_years int[] not null default '{}',
  salary_min int,
  salary_max int,
  salary_currency text,
  posted_at timestamptz,
  is_active boolean not null default true,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  embedding vector(768),                -- filled by the matcher (Phase 1)
  unique (ats, external_id)
);
create index jobs_feed_idx on jobs (is_active, level, posted_at desc);

-- ---------------------------------------------------------------- activity
create table swipes (
  user_id uuid not null references auth.users on delete cascade,
  job_id uuid not null references jobs on delete cascade,
  direction swipe_dir not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

create table applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  job_id uuid not null references jobs on delete cascade,
  status app_status not null default 'queued',
  method text check (method in ('auto', 'guided')),
  tailored_resume_path text,
  proof_path text,                      -- screenshot of the confirmation page
  error text,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);
create index applications_queue_idx on applications (status, created_at);

-- ---------------------------------------------------------------- triggers
create function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger profiles_touch before update on profiles
  for each row execute function touch_updated_at();
create trigger applications_touch before update on applications
  for each row execute function touch_updated_at();

-- New user -> profile + free subscription.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id) values (new.id);
  insert into subscriptions (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Swipe right -> queue an application. Swiping again (e.g. save -> right) upserts.
create function handle_swipe() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'right' then
    insert into applications (user_id, job_id)
    values (new.user_id, new.job_id)
    on conflict (user_id, job_id) do nothing;
  end if;
  return new;
end $$;

create trigger on_swipe after insert or update on swipes
  for each row execute function handle_swipe();

-- ---------------------------------------------------------------- feed
-- Unswiped active jobs that match the user's chosen levels, newest first.
-- Phase 1 replaces the ordering with embedding similarity + rules.
create function get_feed(p_limit int default 20)
returns setof jobs
language sql stable security invoker set search_path = public as $$
  select j.*
  from jobs j
  join profiles p on p.id = auth.uid()
  where j.is_active
    and j.level = any (p.job_levels)
    and (p.grad_year is null or cardinality(j.grad_years) = 0 or p.grad_year = any (j.grad_years))
    and not exists (
      select 1 from swipes s where s.user_id = auth.uid() and s.job_id = j.id
    )
  order by j.posted_at desc nulls last
  limit least(p_limit, 50);
$$;

-- ---------------------------------------------------------------- RLS
alter table profiles      enable row level security;
alter table resumes       enable row level security;
alter table answers_bank  enable row level security;
alter table subscriptions enable row level security;
alter table companies     enable row level security;
alter table jobs          enable row level security;
alter table swipes        enable row level security;
alter table applications  enable row level security;

create policy "own profile" on profiles
  for all using (id = auth.uid()) with check (id = auth.uid());
create policy "own resumes" on resumes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own answers" on answers_bank
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "read own subscription" on subscriptions
  for select using (user_id = auth.uid());   -- writes only via service role / webhooks
create policy "signed-in users read companies" on companies
  for select to authenticated using (true);
create policy "signed-in users read jobs" on jobs
  for select to authenticated using (true);
create policy "own swipes" on swipes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "read own applications" on applications
  for select using (user_id = auth.uid());   -- status changes come from workers
create policy "withdraw own application" on applications
  for delete using (user_id = auth.uid() and status in ('queued', 'needs_user'));

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public) values ('resumes', 'resumes', false)
  on conflict do nothing;

create policy "own resume files" on storage.objects
  for all to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
