// Orders a pool of jobs into a pile: only the student's streams, best fit first, nudged toward fresh postings,
// and spread across companies so one big employer can't fill the whole pile.
// Pure TS, shared by the `feed` edge function and the tests.

import { scoreJob, type Fit, type JobLike, type Seeker } from './match.ts';
import { streamFit, wantedStreams } from './streams.ts';

export interface RankableJob extends JobLike {
  id: string;
  company_name: string;
  posted_at: string | null;
  /** Where it came from: a company's own board, or a job site listing many employers (himalayas). */
  ats?: string;
}

export interface Ranked<J> {
  job: J;
  fit: Fit;
  /** The number the pile is ordered by: fit + freshness − repetition. Not shown to users. */
  rank: number;
}

const DAY = 86_400_000;
/** Same-company penalty per card already in the pile, and the most cards one company gets per pile. */
const REPEAT_PENALTY = 10;
const MAX_PER_COMPANY = 3;
/** Postings older than this are usually filled: they stay out of the pile. */
export const MAX_AGE_DAYS = 60;
/** Job sites listing many employers: a small step behind a company's own board, whose form we can fill. */
const JOB_SITES = new Set(['himalayas']);
const JOB_SITE_PENALTY = 3;

/** Bonus for new postings, falling with age: early applicants get read first. */
export function freshness(postedAt: string | null, now: number): number {
  if (!postedAt) return 0;
  const days = (now - new Date(postedAt).getTime()) / DAY;
  if (Number.isNaN(days)) return 0;
  if (days <= 3) return 8;
  if (days <= 7) return 6;
  if (days <= 14) return 4;
  if (days <= 30) return 1;
  return -3;
}

const tooOld = (postedAt: string | null, now: number) =>
  !!postedAt && (now - new Date(postedAt).getTime()) / DAY > MAX_AGE_DAYS;

export function rankJobs<J extends RankableJob>(jobs: J[], me: Seeker, opts: { limit?: number; now?: number } = {}): Ranked<J>[] {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 30;

  // Jobs clearly in streams the student didn't pick never reach the pile.
  const wanted = wantedStreams(me.streams, me.skills);
  const pool = jobs.filter((job) => streamFit(job, wanted).kind !== 'out' && !tooOld(job.posted_at, now)).map((job) => {
    const fit = scoreJob(job, me);
    // No resume yet → every job is 50, so the pile is simply newest first (still spread across companies).
    const base = (fit.score ?? 50) + freshness(job.posted_at, now) - (job.ats && JOB_SITES.has(job.ats) ? JOB_SITE_PENALTY : 0);
    return { job, fit, base, t: job.posted_at ? new Date(job.posted_at).getTime() : 0 };
  });
  pool.sort((a, b) => b.base - a.base || b.t - a.t);

  // Greedy pick: best remaining job after the repetition penalty for its company.
  const picked: Ranked<J>[] = [];
  const perCompany = new Map<string, number>();
  const left = [...pool];
  while (picked.length < limit && left.length) {
    let best = 0;
    let bestRank = -Infinity;
    // `left` is sorted by base, so once base alone can't beat the best penalised rank we can stop scanning.
    for (let k = 0; k < left.length; k++) {
      if (left[k].base <= bestRank) break;
      const seen = perCompany.get(left[k].job.company_name) ?? 0;
      if (seen >= MAX_PER_COMPANY) continue;
      const r = left[k].base - REPEAT_PENALTY * seen;
      if (r > bestRank) {
        bestRank = r;
        best = k;
      }
    }
    if (bestRank === -Infinity) break; // only companies already at their limit are left
    const [p] = left.splice(best, 1);
    perCompany.set(p.job.company_name, (perCompany.get(p.job.company_name) ?? 0) + 1);
    picked.push({ job: p.job, fit: p.fit, rank: bestRank });
  }
  return picked;
}
