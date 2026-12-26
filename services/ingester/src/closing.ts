// What is safe to store from a feed, and when a job that stopped appearing counts as taken down.

import type { Fetched, RawJob } from './sources.ts';

/** After an incomplete read, a job must be missing this long before we close it. */
const GRACE_DAYS = 3;
/** Not seen by any run for this long: closed even if its board is failing or no longer collected. */
export const STALE_DAYS = 7;

/**
 * Jobs last seen before this time are closed. After a full read that is this run; after a partial one, or an empty
 * one (as often a hiccup as a company with no openings), a few days ago.
 */
export function closeBefore(now: string, fetched: Fetched): string {
  if (!fetched.partial && fetched.length) return now;
  return new Date(Date.parse(now) - GRACE_DAYS * 86_400_000).toISOString();
}

/** A link we can open on someone's phone: a web page over https. Anything else in a feed is dropped. */
export function httpsUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url.trim().replace(/^http:\/\//i, 'https://'));
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

/** Jobs with an id, a title and a safe link, each id once (a feed can repeat one; the database refuses that). */
export function storable(jobs: RawJob[]): RawJob[] {
  const out = new Map<string, RawJob>();
  for (const j of jobs) {
    const apply_url = httpsUrl(j.apply_url);
    if (!apply_url || !j.external_id || !j.title) continue;
    out.set(j.external_id, { ...j, title: j.title.slice(0, 300), apply_url: apply_url === `${j.apply_url}/` ? j.apply_url : apply_url });
  }
  return [...out.values()];
}
