// POST /functions/v1/feed  { limit?: number }  →  { jobs: Job[], ranked: true }
// Ranks the whole pool of unswiped jobs for the signed-in student with the same scorer the app shows,
// instead of handing back the newest few. Runs as the user, so RLS applies throughout.

import { json, oops, serve } from '../_shared/http.ts';
import type { JobSignals, Seeker } from '../_shared/match.ts';
import { rankJobs } from '../_shared/rank.ts';

const POOL = 1000; // newest unswiped jobs considered per request
const MAX_LIMIT = 50;
const CARD_COLUMNS =
  'id, company_name, ats, title, level, location, remote, description, apply_url, grad_years, salary_min, salary_max, salary_currency, posted_at, signals';
const CARD_DESCRIPTION = 1200; // cards show a teaser; the details screen fetches the full text

interface Candidate {
  id: string;
  company_name: string;
  title: string;
  location: string | null;
  remote: boolean;
  grad_years: number[];
  posted_at: string | null;
  signals: JobSignals | null;
  description: string | null;
  /** Which board or job site it came from (company boards rank a step ahead of job sites). */
  ats?: string;
}

serve('feed', async ({ supabase, body }) => {
  const limit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? Math.max(1, Math.min(MAX_LIMIT, Math.floor(body.limit))) : 30;

  const started = Date.now();
  const [profileRes, resumeRes, poolRes] = await Promise.all([
    supabase.from('profiles').select('skills, grad_year, remote_ok, locations, work_countries, open_abroad, needs_sponsorship, streams').single(),
    supabase.from('resumes').select('parsed').eq('is_primary', true).maybeSingle(),
    supabase.rpc('feed_candidates', { p_limit: POOL }),
  ]);
  if (profileRes.error) return oops('feed: profile', profileRes.error);
  if (poolRes.error) return oops('feed: pool', poolRes.error);

  const pr = profileRes.data;
  const seeker: Seeker = {
    skills: pr.skills ?? [],
    gradYear: pr.grad_year,
    remoteOk: pr.remote_ok,
    locations: pr.locations ?? [],
    workCountries: pr.work_countries ?? [],
    openAbroad: pr.open_abroad,
    needsSponsorship: pr.needs_sponsorship,
    streams: pr.streams ?? [],
    degrees: ((resumeRes.data?.parsed?.education ?? []) as { degree: string | null }[]).map((e) => e.degree ?? '').filter(Boolean),
  };

  const pile = rankJobs(poolRes.data as Candidate[], seeker, { limit });
  const ids = pile.map((r) => r.job.id);
  if (!ids.length) return json({ jobs: [], ranked: true });

  // Full rows for just the winners, in ranked order.
  const { data: rows, error } = await supabase.from('jobs').select(CARD_COLUMNS).in('id', ids);
  if (error) return oops('feed: jobs', error);
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  const jobs = ids
    .map((id) => byId.get(id))
    .filter((j) => !!j)
    .map((j) => ({ ...j, description: j.description?.slice(0, CARD_DESCRIPTION) ?? null }));

  return json({ jobs, ranked: true, pool: poolRes.data.length, ms: Date.now() - started });
});
