// Data access. In demo mode everything lives in memory so the app works without a backend.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEMO_JOBS } from './demo';
import { isDemo, supabase } from './supabase';
import { canFill, fetchFormQuestions as fetchQuestions, parseFormUrl, type FormQuestion, type FormTarget } from './guided';
import type { Application, AppStatus, Job, Profile, SwipeDir } from './types';

const demo = {
  swipes: new Map<string, SwipeDir>(),
  apps: new Map<string, Application>(),
  profile: {
    id: 'demo', full_name: 'Demo Student', grad_year: 2027, job_levels: ['internship', 'new_grad'], remote_ok: true,
    skills: ['Python', 'JavaScript', 'TypeScript', 'React', 'Node.js', 'SQL', 'Git', 'AWS'],
    locations: [], work_countries: [], open_abroad: null, needs_sponsorship: null, work_authorization: null, onboarded_at: null, streams: [],
  } as Profile,
  answers: new Map<string, string>(),
  restored: false,
};

// Demo mode keeps only "has finished onboarding" across reloads, so the setup isn't shown every time.
const DEMO_ONBOARDED = 'swipeapply.demo.onboarded_at';
async function restoreDemo() {
  if (demo.restored) return;
  demo.restored = true;
  demo.profile.onboarded_at = await AsyncStorage.getItem(DEMO_ONBOARDED).catch(() => null);
}

const JOB_COLUMNS =
  'id, company_name, ats, title, level, location, remote, description, apply_url, grad_years, salary_min, salary_max, salary_currency, posted_at, signals';
const APP_COLUMNS = `id, status, method, submitted_at, created_at, job:jobs(${JOB_COLUMNS})`;
/** The ledger shows names and titles: leave out each posting's text (up to 20,000 characters a row). */
const LEDGER_COLUMNS = `id, status, method, submitted_at, created_at, job:jobs(${JOB_COLUMNS.replace(' description,', '').replace(', signals', '')})`;

const PROFILE_COLUMNS = 'id, full_name, grad_year, job_levels, remote_ok, skills, locations, work_countries, open_abroad, needs_sponsorship, work_authorization, onboarded_at, streams';

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** The signed-in student's id, from the session on the phone (no network round trip; the server checks the token). */
async function uid(): Promise<string> {
  const { data } = await supabase!.auth.getSession();
  if (!data.session) throw new Error('You’re signed out. Sign in again.');
  return data.session.user.id;
}

/** The readable message a function sent back with its error, or a plain one when it couldn't be reached. */
export async function functionError(error: unknown): Promise<Error> {
  const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
  return new Error(typeof body?.error === 'string' ? body.error : 'Couldn’t reach the server. Check your connection and try again.');
}

/**
 * The next pile. Signed in: the `feed` function ranks every unswiped job server-side (ranked: true).
 * If that function isn't deployed or fails, fall back to the newest jobs and let the app sort them.
 */
export async function fetchFeed(limit = 20): Promise<{ jobs: Job[]; ranked: boolean }> {
  if (isDemo) return { jobs: DEMO_JOBS.filter((j) => !demo.swipes.has(j.id)).slice(0, limit), ranked: false };
  const fn = await supabase!.functions.invoke('feed', { body: { limit } });
  if (!fn.error && Array.isArray(fn.data?.jobs)) return { jobs: fn.data.jobs as Job[], ranked: true };
  console.warn('feed function unavailable, using newest jobs instead:', fn.error?.message);
  return { jobs: must(await supabase!.rpc('get_feed', { p_limit: limit })), ranked: false };
}

export async function recordSwipe(job: Job, direction: SwipeDir): Promise<void> {
  if (isDemo) {
    demo.swipes.set(job.id, direction);
    if (direction === 'right' && !demo.apps.has(job.id)) {
      demo.apps.set(job.id, {
        id: `a-${job.id}`, status: 'queued', method: null, submitted_at: null,
        created_at: new Date().toISOString(), job,
      });
    }
    return;
  }
  // A swipe must not get lost to a patchy signal: it is an application they think they made.
  const row = { user_id: await uid(), job_id: job.id, direction };
  for (let attempt = 0; ; attempt++) {
    const { error } = await supabase!.from('swipes').upsert(row);
    if (!error) return;
    if (attempt === 2) throw new Error(`Couldn’t save your swipe on ${job.company_name}. Check your connection.`);
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
}

export async function fetchSaved(): Promise<Job[]> {
  if (isDemo) return DEMO_JOBS.filter((j) => demo.swipes.get(j.id) === 'up');
  const rows = must(
    await supabase!.from('swipes').select(`job:jobs(${JOB_COLUMNS})`).eq('direction', 'up').order('created_at', { ascending: false }),
  ) as unknown as { job: Job }[];
  return rows.map((r) => r.job);
}

export async function fetchApplications(): Promise<Application[]> {
  if (isDemo) return [...demo.apps.values()].reverse();
  return must(
    await supabase!
      .from('applications')
      .select(LEDGER_COLUMNS)
      .order('created_at', { ascending: false }),
  ) as unknown as Application[];
}

/** How many jobs they picked since `since`. */
export async function countApplications(since: Date): Promise<number> {
  if (isDemo) return [...demo.apps.values()].filter((a) => new Date(a.created_at) >= since).length;
  const { count, error } = await supabase!.from('applications').select('id', { count: 'exact', head: true }).gte('created_at', since.toISOString());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function fetchApplication(id: string): Promise<Application | null> {
  if (isDemo) return [...demo.apps.values()].find((a) => a.id === id) ?? null;
  return must(await supabase!.from('applications').select(APP_COLUMNS).eq('id', id).maybeSingle()) as unknown as Application | null;
}

/**
 * Guided apply: the student reports what they did (opened the form, submitted it, heard back).
 * The server only allows truthful moves on their own application (see report_application).
 */
export async function reportApplication(id: string, status: AppStatus): Promise<void> {
  if (isDemo) {
    const a = [...demo.apps.values()].find((x) => x.id === id);
    if (a) {
      if (['queued', 'needs_user', 'failed'].includes(a.status)) a.method = 'guided';
      if (status === 'applied' && !a.submitted_at) a.submitted_at = new Date().toISOString();
      a.status = status;
    }
    return;
  }
  must(await supabase!.rpc('report_application', { p_app: id, p_status: status }));
}

export async function fetchJob(id: string): Promise<Job | null> {
  if (isDemo) return DEMO_JOBS.find((j) => j.id === id) ?? null;
  return must(await supabase!.from('jobs').select(JOB_COLUMNS).eq('id', id).maybeSingle()) as unknown as Job | null;
}

export async function fetchProfile(): Promise<Profile> {
  if (isDemo) {
    await restoreDemo();
    return { ...demo.profile };
  }
  return must(await supabase!.from('profiles').select(PROFILE_COLUMNS).single());
}

export async function updateProfile(patch: Partial<Omit<Profile, 'id'>>): Promise<void> {
  if (isDemo) {
    Object.assign(demo.profile, patch);
    return;
  }
  must(await supabase!.from('profiles').update(patch).eq('id', await uid()));
}

/** Standard screening answers (work authorization, sponsorship…), reused on every application. */
export async function saveAnswers(answers: Record<string, string>): Promise<void> {
  if (isDemo) {
    for (const [k, v] of Object.entries(answers)) demo.answers.set(k, v);
    return;
  }
  const user_id = await uid();
  const rows = Object.entries(answers).map(([question_key, answer]) => ({ user_id, question_key, answer }));
  must(await supabase!.from('answers_bank').upsert(rows));
}

export async function fetchAnswers(): Promise<Record<string, string>> {
  if (isDemo) return Object.fromEntries(demo.answers);
  const rows = must(await supabase!.from('answers_bank').select('question_key, answer')) as { question_key: string; answer: string }[];
  return Object.fromEntries(rows.map((r) => [r.question_key, r.answer]));
}

/** Saves the onboarding choices and marks setup as finished. */
export async function completeOnboarding(patch: Partial<Omit<Profile, 'id' | 'onboarded_at'>>): Promise<void> {
  const onboarded_at = new Date().toISOString();
  await updateProfile({ ...patch, onboarded_at });
  if (isDemo) await AsyncStorage.setItem(DEMO_ONBOARDED, onboarded_at).catch(() => {});
}

/** Demo only: forget onboarding so it can be walked through again. */
export async function resetDemoOnboarding(): Promise<void> {
  demo.profile.onboarded_at = null;
  await AsyncStorage.removeItem(DEMO_ONBOARDED).catch(() => {});
}

/**
 * Where a job's application form is (Greenhouse, Lever or Ashby), even when a Greenhouse form is embedded on
 * the company's own careers site. null for an ATS we can't fill.
 */
export async function formTarget(job: Job): Promise<FormTarget | null> {
  if (!canFill(job.ats)) return null;
  const direct = parseFormUrl(job.ats, job.apply_url);
  if (direct || isDemo) return direct;
  const row = must(
    await supabase!.from('jobs').select('external_id, company:companies(board_token)').eq('id', job.id).maybeSingle(),
  ) as unknown as { external_id: string; company: { board_token: string } | null } | null;
  return row?.company?.board_token ? { ats: job.ats, board: row.company.board_token, id: row.external_id } : null;
}

/** The questions on a job's application form, from the ATS's own public data. */
export const fetchFormQuestions = (t: FormTarget): Promise<FormQuestion[]> => fetchQuestions(t);

/**
 * Claude's draft of the student's answer to one open question on this job's form, written from their resume
 * and the job post (draft-answer function). Saved drafts come back free; `fresh` asks for a new one.
 * null in the demo, where there is no server.
 */
export async function draftAnswer(jobId: string, question: string, fresh = false): Promise<string | null> {
  if (isDemo) return null;
  const fn = await supabase!.functions.invoke('draft-answer', { body: { job_id: jobId, question, fresh } });
  if (fn.error) throw await functionError(fn.error);
  return (fn.data as { draft?: string } | null)?.draft ?? null;
}

/** Deletes the account and everything in it (resume files, answers, applications), then signs out here. */
export async function deleteAccount(): Promise<void> {
  if (isDemo) return;
  const fn = await supabase!.functions.invoke('delete-account', { body: { confirm: 'delete' } });
  if (fn.error) throw await functionError(fn.error);
  await supabase!.auth.signOut({ scope: 'local' });
}
