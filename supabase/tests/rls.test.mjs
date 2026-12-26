// cd supabase/tests && npm test
// Runs every migration in a throwaway Postgres (PGlite, in memory) and then tries to break the rules as a
// signed-out visitor and as two students. Supabase's own parts (auth, storage, roles) are stubbed just enough.

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
let db, company, job;

const STUBS = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  -- What Supabase sets up: new tables and functions are open to the API roles unless a migration says no.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
`;

/** Runs SQL the way the API would for this caller (null = signed out). */
async function as(uid, sql, params) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    return (await tx.query(sql, params)).rows;
  });
}
const refused = (p, re = /permission denied|row-level security/) => assert.rejects(p, re);

before(async () => {
  db = await PGlite.create({ extensions: { vector } });
  await db.exec(STUBS);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(f, dir), 'utf8')).catch((e) => {
      throw new Error(`${f}: ${e.message}`);
    });
  }
  await db.query('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [A, 'a@example.com', B, 'b@example.com']);
  company = (await db.query(`insert into companies (name, ats, board_token) values ('Acme', 'lever', 'acme') returning id`)).rows[0].id;
  job = (
    await db.query(
      `insert into jobs (company_id, company_name, ats, external_id, title, level, apply_url, posted_at)
       values ($1, 'Acme', 'lever', '1', 'SDE Intern', 'internship', 'https://jobs.lever.co/acme/1', now()) returning id`,
      [company],
    )
  ).rows[0].id;
});

test('signing up makes a profile; each student sees and edits only their own', async () => {
  assert.deepEqual((await as(A, 'select id from profiles')).map((r) => r.id), [A]);
  await as(A, `update profiles set full_name = 'A', skills = '{Go}' where id = $1`, [A]);
  assert.equal((await as(A, `update profiles set full_name = 'hacked' where id = $1 returning id`, [B])).length, 0);
  assert.equal((await as(A, 'delete from profiles returning id')).length, 0, 'a profile cannot be deleted by hand');
});

test('signed-out visitors get nothing and can call nothing', async () => {
  for (const t of ['profiles', 'resumes', 'answers_bank', 'answer_drafts', 'jobs', 'companies', 'swipes', 'applications', 'subscriptions'])
    assert.equal((await as(null, `select * from ${t}`)).length, 0, t);
  for (const f of ['get_feed(5)', 'feed_candidates(5)', 'claim_draft()', `set_primary_resume('${A}')`, `report_application('${A}', 'applied')`])
    await refused(as(null, `select * from ${f}`));
});

test('the feed, a swipe and the application it makes work, and stay private', async () => {
  assert.equal((await as(A, 'select * from feed_candidates(10)')).length, 1);
  assert.equal((await as(A, 'select * from get_feed(10)')).length, 1);
  await as(A, `insert into swipes (user_id, job_id, direction) values ($1, $2, 'right')`, [A, job]);
  assert.equal((await as(A, 'select * from feed_candidates(10)')).length, 0);
  const [app] = await as(A, 'select id, status from applications');
  assert.equal(app.status, 'queued');
  assert.equal((await as(B, 'select * from applications')).length, 0);
  await assert.rejects(as(B, `select * from report_application($1, 'applied')`, [app.id]), /not found/);
  assert.equal((await as(A, `select * from report_application($1, 'applied')`, [app.id]))[0].status, 'applied');
  assert.equal((await as(A, `update applications set status = 'offer' returning id`)).length, 0, 'no direct status changes');
  await refused(as(B, `insert into swipes (user_id, job_id, direction) values ($1, $2, 'left')`, [A, job]));
});

test('students cannot write jobs, companies or their own plan', async () => {
  await refused(as(A, `insert into companies (name, ats, board_token) values ('X', 'lever', 'x')`));
  assert.equal((await as(A, `update jobs set apply_url = 'https://evil.example' returning id`)).length, 0);
  assert.equal((await as(A, `update subscriptions set plan = 'pro' returning user_id`)).length, 0);
});

test('resumes: own folder only, one primary, a cap on how many', async () => {
  const add = (uid, path) => as(uid, `insert into resumes (user_id, storage_path) values ($1, $2) returning id`, [uid, path]);
  const [r] = await add(A, `${A}/1.pdf`);
  await as(A, 'select set_primary_resume($1)', [r.id]);
  await refused(add(A, `${B}/1.pdf`), /resumes_own_path/);
  assert.equal((await as(B, 'select * from resumes')).length, 0);
  for (let i = 2; i <= 25; i++) await add(A, `${A}/${i}.pdf`);
  await refused(add(A, `${A}/26.pdf`), /too many rows/);
});

test('oversized answers are refused', async () => {
  const put = (n) => as(A, `insert into answers_bank (user_id, question_key, answer) values ($1, 'k${n}', $2)`, [A, 'x'.repeat(n)]);
  await put(500);
  await refused(put(10001), /answers_sizes/);
});

test('draft allowance: 15 a minute, 40 a day, and no way to reset it', async () => {
  const claim = async (uid = A) => (await as(uid, 'select claim_draft() as r'))[0].r;
  for (let i = 0; i < 15; i++) assert.equal(await claim(), 'ok');
  assert.equal(await claim(), 'minute');
  await refused(as(A, 'delete from draft_usage'));
  await refused(as(A, 'select * from draft_usage'));
  await as(A, 'delete from answer_drafts'); // their own drafts: allowed, and changes nothing here
  assert.equal(await claim(), 'minute');
  assert.equal(await claim(B), 'ok', 'one student cannot use up another’s');
  await db.query(`update draft_usage set created_at = now() - interval '2 hours' where user_id = $1`, [A]);
  for (let i = 0; i < 25; i++) {
    if (i === 14) await db.query(`update draft_usage set created_at = now() - interval '2 hours' where user_id = $1`, [A]);
    assert.equal(await claim(), 'ok');
  }
  assert.equal(await claim(), 'day');
});

test('a job link must be a web page over https', async () => {
  for (const url of ['javascript:alert(1)', 'http://plain.example', 'https://', 'intent://x'])
    await refused(db.query('update jobs set apply_url = $1', [url]), /jobs_https/);
});

test('no table is left without row level security, and definer functions pin their search path', async () => {
  const open = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
  assert.deepEqual(open.rows, []);
  const loose = await db.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and proconfig is null`);
  assert.deepEqual(loose.rows, []);
});

test('deleting the sign-in takes everything of theirs with it', async () => {
  await db.query('delete from auth.users where id = $1', [A]);
  for (const t of ['resumes', 'answers_bank', 'swipes', 'applications', 'draft_usage', 'subscriptions'])
    assert.equal((await db.query(`select 1 from ${t} where user_id = $1`, [A])).rows.length, 0, t);
  assert.equal((await db.query('select 1 from jobs')).rows.length, 1);
});
