// One entry point for every ATS we can fill: where a job's form is, how to read its questions, and the page
// to open. The app uses these; each ATS's details live in greenhouse.ts, lever.ts and ashby.ts.

import { type Ats, type FormQuestion, type FormTarget } from './applyForm.ts';
import { ASHBY_API, ashbyFormUrl, ashbyQuery, ashbyQuestions, parseAshbyUrl } from './ashby.ts';
import { formUrl as greenhouseFormUrl, greenhouseQuestions, parseGreenhouseUrl, questionsUrl, type GhJob } from './greenhouse.ts';
import { leverFormUrl, leverQuestions, parseLeverUrl } from './lever.ts';

export const FILLABLE: Ats[] = ['greenhouse', 'lever', 'ashby'];
export const canFill = (ats: string): ats is Ats => (FILLABLE as string[]).includes(ats);

/** The form behind an apply URL, if it's one we can fill. `boardToken` helps for Greenhouse on company sites. */
export function parseFormUrl(ats: Ats, url: string, boardToken?: string | null): FormTarget | null {
  if (ats === 'lever') return parseLeverUrl(url);
  if (ats === 'ashby') return parseAshbyUrl(url);
  const gh = parseGreenhouseUrl(url, boardToken);
  return gh ? { ats: 'greenhouse', ...gh } : null;
}

/** The page the student fills in, inside the app. */
export function formPageUrl(t: FormTarget): string {
  return t.ats === 'lever' ? leverFormUrl(t) : t.ats === 'ashby' ? ashbyFormUrl(t) : greenhouseFormUrl(t.board, t.id);
}

/** Read the form's questions from the ATS's own public data. `fetcher` is the platform's fetch. */
export async function fetchFormQuestions(t: FormTarget, fetcher: typeof fetch = fetch): Promise<FormQuestion[]> {
  if (t.ats === 'greenhouse') {
    const res = await fetcher(questionsUrl(t.board, t.id));
    if (!res.ok) throw new Error(`Greenhouse said ${res.status}`);
    return greenhouseQuestions((await res.json()) as GhJob);
  }
  if (t.ats === 'lever') {
    const res = await fetcher(leverFormUrl(t));
    if (!res.ok) throw new Error(`Lever said ${res.status}`);
    const qs = leverQuestions(await res.text());
    if (!qs.length) throw new Error('Could not read the Lever form.');
    return qs;
  }
  const res = await fetcher(ASHBY_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: ashbyQuery(t) });
  if (!res.ok) throw new Error(`Ashby said ${res.status}`);
  const qs = ashbyQuestions(await res.json());
  if (!qs.length) throw new Error('Could not read the Ashby form.');
  return qs;
}
