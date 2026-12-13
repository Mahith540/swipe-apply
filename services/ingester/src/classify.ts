// Decides whether a posting is for students / new grads, and which grad years it targets.

import { jobCountries } from '../../../supabase/functions/_shared/match.ts';
import type { RawJob } from './sources.ts';

export type Level = 'internship' | 'new_grad';

const INTERN = /\b(intern|internship|co-?op|summer analyst|summer associate|apprentice(ship)?)\b/i;
// Indian titles too: "SDE 1", "Graduate Engineer Trainee", "Associate SDE", "Software Engineer - Fresher".
const NEW_GRAD =
  /\b(new grad(uate)?|recent grad(uate)?|university grad(uate)?|graduate (program|scheme|engineer|analyst|trainee)|early career|entry[- ]level|campus (hire|hiring|recruit\w*)|junior|freshers?|trainee|associate (software|engineer|developer|data|product|analyst|sde)|associate software development engineer)\b|\b(engineer|developer|analyst|scientist|sde|software development engineer)\s*[-–]?\s*(i|1)\b/i;
const SENIOR =
  /\b(senior|sr\.?|staff|principal|lead|manager|director|head|vp|avp|agm|dgm|deputy|architect|ii|iii|iv|2|3)\b/i;
// Indian postings often mark entry-level roles only in the text: "0-2 years", "freshers welcome", "2026 batch".
const FRESHER_TEXT =
  /\bfreshers?\b|\b0\s*(?:-|–|to)\s*[12]\s*\+?\s*(?:years?|yrs?)\b|\b20\d{2}\s*(?:batch|pass[- ]?outs?|graduates)\b|\b(?:batch|year of passing|yop)\s*(?:of|:|-)?\s*20\d{2}\b/i;

export function classifyLevel(job: RawJob): Level | null {
  const title = job.title;
  const type = job.employment_type ?? '';
  if (INTERN.test(title) || /intern/i.test(type)) return 'internship';
  if (SENIOR.test(title)) return null;
  if (NEW_GRAD.test(title) || /\bentry[- ]level\b/i.test(type)) return 'new_grad';
  if (FRESHER_TEXT.test(job.description.slice(0, 6000))) return 'new_grad';
  return null;
}

// Pulls graduation years from the posting: "graduating between Dec 2026 and Jun 2027", "2026 batch",
// "2025/2026 passouts", "Year of passing: 2026".
export function gradYears(job: RawJob): number[] {
  const text = `${job.title}\n${job.description}`;
  const years = new Set<number>();
  const now = new Date().getFullYear();
  for (const m of text.matchAll(/[^.\n]*(?:graduat|batch|pass[- ]?outs?|passing out|year of passing|\byop\b|class of)[^.\n]*/gi)) {
    for (const y of m[0].matchAll(/\b(20\d{2})\b/g)) {
      const n = Number(y[1]);
      if (n >= now - 1 && n <= now + 4) years.add(n);
    }
  }
  return [...years].sort();
}

/**
 * Is this posting in one of `countries` (ISO codes)? Its location decides ("Bengaluru", "Remote - India",
 * "Gurugram, Haryana"); when the location names no country ("In-Office", "Flexible"), the title can
 * ("Software Engineer Intern - London, UK"). Naming no country at all means no.
 */
export function inCountries(location: string | null, countries: string[], title = ''): boolean {
  const where = jobCountries(location).length ? jobCountries(location) : jobCountries(title);
  return where.some((c) => countries.includes(c));
}
