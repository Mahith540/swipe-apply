-- Security hardening. Nothing here changes what a signed-in student can see or do in the app; it closes the
-- ways around it (calling the API directly) and stops one account from using up shared resources.

-- ------------------------------------------------------------- AI draft allowance
-- The daily limit used to count rows in answer_drafts. That could be bypassed two ways: "write another draft"
-- overwrites the same row (so the count never grew), and students may delete their own drafts. Each paid-for
-- draft now leaves a row here that only the database itself can write or remove.
create table draft_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create index draft_usage_user_time on draft_usage (user_id, created_at);
alter table draft_usage enable row level security; -- no policies: unreachable through the API
revoke all on draft_usage from anon, authenticated;

-- Takes one draft from the caller's allowance: 'ok', or which limit was hit ('minute' / 'day').
create function claim_draft() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  -- One claim at a time per student, so parallel requests can't slip past the count.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('claim_draft:' || me::text, 0));
  delete from public.draft_usage where user_id = me and created_at < now() - interval '2 days';
  if (select count(*) from public.draft_usage where user_id = me and created_at > now() - interval '1 day') >= 40 then
    return 'day';
  end if;
  if (select count(*) from public.draft_usage where user_id = me and created_at > now() - interval '1 minute') >= 15 then
    return 'minute';
  end if;
  insert into public.draft_usage (user_id) values (me);
  return 'ok';
end $$;

-- ------------------------------------------------------------- functions
-- Supabase lets the anonymous role call every new function by default. None of ours are for signed-out visitors.
revoke all on function claim_draft() from public, anon;
revoke all on function get_feed(int) from public, anon;
revoke all on function feed_candidates(int) from public, anon;
revoke all on function set_primary_resume(uuid) from public, anon;
revoke all on function report_application(uuid, app_status) from public, anon;
grant execute on function claim_draft() to authenticated;
grant execute on function get_feed(int) to authenticated;
grant execute on function feed_candidates(int) to authenticated;
grant execute on function set_primary_resume(uuid) to authenticated;
grant execute on function report_application(uuid, app_status) to authenticated;
-- Trigger functions run from their triggers only.
revoke all on function handle_new_user() from public, anon, authenticated;
revoke all on function handle_swipe() from public, anon, authenticated;
revoke all on function touch_updated_at() from public, anon, authenticated;

-- Functions that run with the owner's rights must never pick up a same-named table from a temp schema.
alter function handle_new_user() set search_path = public, pg_temp;
alter function handle_swipe() set search_path = public, pg_temp;
alter function report_application(uuid, app_status) set search_path = public, pg_temp;
alter function touch_updated_at() set search_path = '';

-- ------------------------------------------------------------- row level security
-- Same rules, for signed-in users only, with auth.uid() looked up once per query instead of once per row.
-- A profile can be read and edited, not deleted: the row is made at sign-up and goes with the account.
drop policy "own profile" on profiles;
create policy "read own profile" on profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "edit own profile" on profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter policy "own resumes" on resumes to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
alter policy "own answers" on answers_bank to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "read own subscription" on subscriptions to authenticated
  using (user_id = (select auth.uid()));
alter policy "own swipes" on swipes to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "read own applications" on applications to authenticated
  using (user_id = (select auth.uid()));
alter policy "withdraw own application" on applications to authenticated
  using (user_id = (select auth.uid()) and status in ('queued', 'needs_user'));
alter policy "own drafts" on answer_drafts to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ------------------------------------------------------------- limits on what one account can store
-- Far above real use. NOT VALID: checked on every new write, without judging rows that are already there.
alter table profiles add constraint profiles_sizes check (
  length(full_name) <= 200 and length(degree) <= 300
  and cardinality(majors) <= 50 and cardinality(skills) <= 500 and cardinality(locations) <= 100
  and cardinality(work_countries) <= 100 and cardinality(streams) <= 50
) not valid;
alter table answers_bank add constraint answers_sizes check (
  length(question_key) <= 200 and length(answer) <= 10000
) not valid;
alter table answer_drafts add constraint drafts_sizes check (
  length(question_key) <= 200 and length(question) <= 2000 and length(draft) <= 20000
) not valid;
alter table resumes add constraint resumes_sizes check (
  length(file_name) <= 300 and length(text) <= 200000 and length(parsed::text) <= 500000
) not valid;
-- A resume row may only point into its owner's folder.
alter table resumes add constraint resumes_own_path check (starts_with(storage_path, user_id::text || '/')) not valid;

create function cap_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n bigint;
begin
  execute pg_catalog.format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= tg_argv[0]::bigint then
    raise exception 'too many rows in % for one account', tg_table_name using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function cap_rows() from public, anon, authenticated;
create trigger resumes_cap before insert on resumes for each row execute function cap_rows('25');
create trigger answers_cap before insert on answers_bank for each row execute function cap_rows('2000');

-- ------------------------------------------------------------- jobs
-- Links come from outside feeds and are opened on people's phones: web pages over https only.
alter table jobs add constraint jobs_https check (apply_url ~* '^https://[^/[:space:]]+') not valid;

-- ------------------------------------------------------------- indexes
-- Foreign keys without one make closing a company's jobs, and deleting an account, read whole tables.
create index resumes_user_idx on resumes (user_id);
create index jobs_company_idx on jobs (company_id);
create index jobs_seen_idx on jobs (last_seen_at) where is_active;
create index swipes_job_idx on swipes (job_id);
create index applications_job_idx on applications (job_id);
create index answer_drafts_job_idx on answer_drafts (job_id);
