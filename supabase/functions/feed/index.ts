// POST /functions/v1/feed  { limit?: number }  →  { jobs: Job[], ranked: true }
// Ranks the whole pool of unswiped jobs for the signed-in student with the same scorer the app shows,
// instead of handing back the newest few. Runs as the user, so RLS applies throughout.

import { createClient } from 'npm:@supabase/supabase-js@2';
import type { JobSignals, Seeker } from '../_shared/match.ts';
import { rankJobs } from '../_shared/rank.ts';

const POOL = 1000; // newest unswiped jobs considered per request
const MAX_LIMIT = 50;
const CARD_DESCRIPTION = 1200; // cards show a teaser; the details screen fetches the full text

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Not signed in' }, 401);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return json({ error: 'Not signed in' }, 401);

  let limit = 30;
  try {
    const body = await req.json();
    if (Number.isFinite(body?.limit)) limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(body.limit)));
  } catch {
    // empty body is fine
  }

  const started = Date.now();
  const [profileRes, resumeRes, poolRes] = await Promise.all([
    supabase.from('profiles').select('skills, grad_year, remote_ok, locations, work_countries, open_abroad, needs_sponsorship, streams').single(),
    supabase.from('resumes').select('parsed').eq('is_primary', true).maybeSingle(),
    supabase.rpc('feed_candidates', { p_limit: POOL }),
  ]);
  if (profileRes.error) return json({ error: profileRes.error.message }, 500);
  if (poolRes.error) return json({ error: poolRes.error.message }, 500);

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
  const { data: rows, error } = await supabase.from('jobs').select('*').in('id', ids);
  if (error) return json({ error: error.message }, 500);
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  const jobs = ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map(({ embedding: _e, ...j }) => ({ ...j, description: j.description?.slice(0, CARD_DESCRIPTION) ?? null }));

  return json({ jobs, ranked: true, pool: poolRes.data.length, ms: Date.now() - started });
});
