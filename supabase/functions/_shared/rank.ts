// Orders a pool of jobs into a pile: only the student's streams, best fit first, nudged toward fresh postings,
// and spread across companies so one big employer can't fill the whole pile.
// Pure TS, shared by the `feed` edge function and the tests.

import { scoreJob, type Fit, type JobLike, type Seeker } from './match.ts';
import { streamFit, wantedStreams } from './streams.ts';

export interface RankableJob extends JobLike {
  id: string;
  company_name: string;
  posted_at: string | null;
}

export interface Ranked<J> {
  job: J;
  fit: Fit;
  /** The number the pile is ordered by: fit + freshness − repetition. Not shown to users. */
  rank: number;
}

const DAY = 86_400_000;
/** Same-company penalty per card already in the pile. */
const REPEAT_PENALTY = 6;

/** Small bonus for new postings: early applicants get read first. */
export function freshness(postedAt: string | null, now: number): number {
  if (!postedAt) return 0;
  const days = (now - new Date(postedAt).getTime()) / DAY;
  if (Number.isNaN(days)) return 0;
  if (days <= 3) return 5;
  if (days <= 14) return 3;
  if (days <= 45) return 0;
  return -4;
}

export function rankJobs<J extends RankableJob>(jobs: J[], me: Seeker, opts: { limit?: number; now?: number } = {}): Ranked<J>[] {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 30;

  // Jobs clearly in streams the student didn't pick never reach the pile.
  const wanted = wantedStreams(me.streams, me.skills);
  const pool = jobs.filter((job) => streamFit(job, wanted).kind !== 'out').map((job) => {
    const fit = scoreJob(job, me);
    // No resume yet → every job is 50, so the pile is simply newest first (still spread across companies).
    const base = (fit.score ?? 50) + freshness(job.posted_at, now);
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
      const r = left[k].base - REPEAT_PENALTY * (perCompany.get(left[k].job.company_name) ?? 0);
      if (r > bestRank) {
        bestRank = r;
        best = k;
      }
    }
    const [p] = left.splice(best, 1);
    perCompany.set(p.job.company_name, (perCompany.get(p.job.company_name) ?? 0) + 1);
    picked.push({ job: p.job, fit: p.fit, rank: bestRank });
  }
  return picked;
}
