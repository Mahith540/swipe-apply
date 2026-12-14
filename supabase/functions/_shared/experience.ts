// How much work experience a posting asks for, read from its text. The ingester drops postings that want
// 2+ years; the app shows the ask on the card and the job page ("0–1 yrs", "Freshers", "None listed").

const Y = String.raw`(?:years?|yrs?)`;
const N = String.raw`(\d{1,2}(?:\.\d)?)`;
const DASH = String.raw`\s*(?:-|–|—|to)\s*`;
// "3-7 years", "0 months – 5 years", "1 + years", "5+ yrs", "minimum 3 years", "at least 2 years", "2 years of experience".
const YEARS_RE = new RegExp(
  [
    String.raw`\b${N}\s*(months?|\+|plus)?${DASH}${N}\s*\+?\s*${Y}`, // 1 lo, 2 unit, 3 hi
    String.raw`\b${N}\s*\+\s*${Y}`, // 4 lo+
    String.raw`\b(?:minimum|min\.?|at\s*least|atleast)\s*(?:of\s*)?${N}\s*\+?\s*${Y}`, // 5 lo+
    String.raw`\b(?:up\s*to|upto|maximum|max\.?)\s*${N}\s*${Y}`, // 6 hi only
    String.raw`\b${N}\s*${Y}\b`, // 7 exact
  ].join('|'),
  'gi',
);
const ABOUT_WORK = /experien|\bexp\b|\bwork|industry|hands[- ]on|professional|relevant|articleship|\bin\s+(?:a|an|the)?\s*\w+/i;
export const FRESHER_TEXT =
  /\bfreshers?\b|\b0\s*(?:-|–|to)\s*[12]\s*\+?\s*(?:years?|yrs?)\b|\b20\d{2}\s*(?:batch|pass[- ]?outs?|graduates)\b|\b(?:batch|year of passing|yop)\s*(?:of|:|-)?\s*20\d{2}\b/i;

export interface ExperienceAsk {
  /** Fewest years asked for. */
  min: number;
  /** Most years in that same ask ("0–2 years" → 2); null for "3+ years" or a single figure. */
  max: number | null;
  /** "3+ years", "at least 2 years". */
  plus: boolean;
}

/**
 * The smallest experience ask in the posting, or null when it asks for none. Only counts a number that sits next
 * to words about work ("experience", "in product analytics", "relevant") or stands alone on its line under an
 * Experience heading ("5-7 Years"); company ages ("founded 25 years ago") and counts over 15 are ignored.
 */
export function experienceAsk(text: string): ExperienceAsk | null {
  let best: ExperienceAsk | null = null;
  for (const m of text.matchAll(YEARS_RE)) {
    const months = /^months?$/i.test(m[2] ?? '');
    let ask: ExperienceAsk;
    if (m[1] != null) ask = { min: months ? Number(m[1]) / 12 : Number(m[1]), max: Number(m[3]), plus: false };
    else if (m[4] != null) ask = { min: Number(m[4]), max: null, plus: true };
    else if (m[5] != null) ask = { min: Number(m[5]), max: null, plus: true };
    else if (m[6] != null) ask = { min: 0, max: Number(m[6]), plus: false };
    else ask = { min: Number(m[7]), max: null, plus: false };
    if (!(ask.min <= 15) || (ask.max != null && ask.max > 20)) continue;

    const i = m.index!;
    const lineStart = text.lastIndexOf('\n', i) + 1;
    const lineEnd = text.indexOf('\n', i + m[0].length);
    const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
    const near = text.slice(Math.max(lineStart, i - 40), i + m[0].length + 50);
    const alone = line.replace(/^[\s•*\-–:]+|[\s.:]+$/g, '').length <= m[0].length + 2;
    if (/\b(ago|old|since|founded|legacy|history|warranty)\b/i.test(near)) continue;
    if (!alone && !ABOUT_WORK.test(near)) continue;

    if (!best || ask.min < best.min || (ask.min === best.min && (ask.max ?? 99) < (best.max ?? 99))) best = ask;
  }
  if (best) best.min = Math.floor(best.min);
  return best;
}

/** Fewest years of work the posting asks for, or null when it asks for none. */
export const requiredYears = (text: string): number | null => experienceAsk(text)?.min ?? null;

const yrs = (n: number) => `${n} yr${n === 1 ? '' : 's'}`;

/** For the card: "0–1 yrs", "1+ yrs", "Up to 1 yr", "Freshers", or "None listed". */
export function experienceLabel(text: string | null | undefined): string {
  const t = (text ?? '').slice(0, 8000);
  const a = experienceAsk(t);
  if (!a) return FRESHER_TEXT.test(t) ? 'Freshers' : 'None listed';
  if (a.max != null && a.min === 0) return a.max ? `0–${a.max} yrs` : 'Freshers';
  if (a.max != null) return `${a.min}–${a.max} yrs`;
  if (a.plus) return `${a.min}+ yrs`;
  return yrs(a.min);
}
