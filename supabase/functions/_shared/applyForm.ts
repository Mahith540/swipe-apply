// Autofill, part 1, for every supported ATS: a form's questions in one shape, and what goes in each field,
// using only what the student told us. Each ATS has a small reader that turns its own form description into
// FormQuestion[] (greenhouse.ts, lever.ts, ashby.ts) and a page script that types the plan into the real form
// (greenhouseFill.ts, formFill.ts). The student reviews and taps the form's own Submit button.
//
// Never filled for them: consent / privacy / NDA / "I certify" questions (their agreement, their tap),
// and voluntary demographic or EEO questions. Unknown required answers are left for the student.

import type { Answer } from './answers.ts';
import { COUNTRIES, jobCountries } from './match.ts';

export type Ats = 'greenhouse' | 'lever' | 'ashby';

/** A standard field whose meaning we know from the form itself, not from its label. */
export type Role =
  | 'first_name' | 'last_name' | 'full_name' | 'preferred_name' | 'email' | 'phone' | 'location'
  | 'resume' | 'cover_letter' | 'company' | 'linkedin' | 'github' | 'portfolio' | 'link' | 'comments' | 'eeo';

export type FieldKind = 'text' | 'textarea' | 'file' | 'select' | 'multiselect' | 'location' | 'boolean';

export interface FormQuestion {
  /** How the page script finds the field: an element id or form field name, per ATS. */
  name: string;
  label: string;
  required: boolean;
  kind: FieldKind;
  options?: string[];
  role?: Role;
}

export type FillSource = 'resume' | 'setup' | 'saved' | 'draft' | 'written' | 'file' | 'you' | 'consent' | 'voluntary';

export interface FillItem extends FormQuestion {
  /** What we'll type or pick. null = nothing (the student fills it in the form or in the prep list). */
  value: string | null;
  source: FillSource;
  /** answers_bank key to save the student's answer under, so the next form fills it automatically. */
  saveKey?: string;
}

/** Where a job's form lives: which ATS, which board (company), which posting. */
export interface FormTarget {
  ats: Ats;
  board: string;
  id: string;
  /** Lever's EU boards live on jobs.eu.lever.co. */
  host?: string;
}

/** answers_bank key for a custom question, so the same question at another company reuses the answer. */
export const questionKey = (label: string) =>
  'q:' + label.toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);

const CONSENT = /\b(i (acknowledge|agree|consent|certify|confirm|understand)|privacy (notice|policy)|nda\b|non-disclosure|consent|terms|indicate your agreement|background (check|verification)|by (submitting|checking)|acknowledge)/i;
const VOLUNTARY = /\b(gender|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|pronoun|transgender|demographic)/i;

/** Pick the option that means `answer` (exact, then starts-with, then a few common meanings). */
/**
 * "How many years of experience?" from the months on the resume. For a list of ranges ("1-4", "4-6", "8+") the
 * range that holds it, or the lowest one when the student has less than any; for a text box, the figure itself.
 */
export function yearsAnswer(text: string | null, options?: string[]): string | null {
  if (!text) return null;
  const m = text.match(/^([\d.]+)\s*(months|years)?/);
  const years = m ? Number(m[1]) / (m[2] === 'months' ? 12 : 1) : 0;
  if (!options?.length) return text;
  const ranges = options.map((o) => {
    const n = o.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*\+|less than\s*(\d+)|^\s*(\d+)\b|fresher|no experience|none/i);
    if (!n) return null;
    if (n[1]) return { o, lo: Number(n[1]), hi: Number(n[2]) };
    if (n[3]) return { o, lo: Number(n[3]), hi: Infinity };
    if (n[4]) return { o, lo: 0, hi: Number(n[4]) };
    if (n[5]) return { o, lo: Number(n[5]), hi: Number(n[5]) + 1 };
    return { o, lo: 0, hi: 0.5 };
  }).filter((x): x is { o: string; lo: number; hi: number } => !!x);
  if (!ranges.length) return null;
  const inside = ranges.find((r) => years >= r.lo && years < r.hi) ?? ranges.find((r) => years >= r.lo && years <= r.hi);
  return (inside ?? ranges.reduce((a, b) => (b.lo < a.lo ? b : a))).o;
}

export function matchOption(options: string[], answer: string | null): string | null {
  if (!answer) return null;
  const a = answer.trim().toLowerCase();
  const exact = options.find((o) => o.trim().toLowerCase() === a);
  if (exact) return exact;
  const starts = options.find((o) => o.trim().toLowerCase().startsWith(a) || a.startsWith(o.trim().toLowerCase()));
  if (starts) return starts;
  const yes = /^(yes|y|true)\b/.test(a), no = /^(no|n|false|not needed)\b/.test(a);
  if (yes) return options.find((o) => /^yes\b/i.test(o)) ?? null;
  if (no) return options.find((o) => /^no\b/i.test(o)) ?? null;
  if (/immediate|^none|student|^0\b|right away|now/.test(a)) {
    return options.find((o) => /immediate|^0\b|no notice|less than|^none/i.test(o)) ?? null;
  }
  return null;
}

/** "Authorized to work in the United States?" → "US". Falls back to the job's own country. */
function countryIn(label: string, jobLocation: string | null): string | null {
  const named = jobCountries(label).concat(/\bunited states|\bu\.?s\.?\b|america/i.test(label) ? ['US'] : []);
  if (named.length) return named[0];
  const where = jobCountries(jobLocation);
  return where.length === 1 ? where[0] : null;
}

export interface PlanInput {
  questions: FormQuestion[];
  jobLocation: string | null;
  sheet: Answer[];
  bank: Record<string, string>;
  workCountries: string[];
}

export function planAnswers({ questions, jobLocation, sheet, bank, workCountries }: PlanInput): FillItem[] {
  const s = (key: string) => sheet.find((a) => a.key === key)?.value ?? null;
  const items: FillItem[] = [];

  for (const q of questions) {
    const label = q.label.replace(/\s+/g, ' ').trim();
    const options = q.kind === 'boolean' ? ['Yes', 'No'] : q.options;
    const item: FillItem = { ...q, label, options, value: null, source: 'you' };
    const set = (value: string | null, source: FillSource, saveKey?: string) => {
      const v = options?.length ? matchOption(options, value) : value;
      item.value = v;
      item.source = v != null ? source : 'you';
      if (saveKey) item.saveKey = saveKey;
    };

    switch (q.role) {
      case 'resume':
        item.value = 'Tailored resume (PDF)';
        item.source = 'file';
        break;
      case 'cover_letter':
      case 'comments':
        item.source = q.required ? 'you' : 'voluntary'; // a cover letter is theirs to write
        break;
      case 'preferred_name':
        item.source = 'voluntary';
        break;
      case 'eeo':
        item.source = q.required ? 'you' : 'voluntary';
        break;
      case 'first_name': set(s('first_name'), 'resume'); break;
      case 'last_name': set(s('last_name'), 'resume'); break;
      case 'full_name': set(s('full_name'), 'resume'); break;
      case 'email': set(s('email'), 'resume'); break;
      case 'phone': set(s('phone'), 'resume'); break;
      case 'location': set(bank.current_city ?? s('current_city'), 'setup', 'current_city'); break;
      case 'linkedin': set(s('linkedin'), 'resume'); break;
      case 'github': set(s('github'), 'resume'); break;
      case 'portfolio': set(s('portfolio') ?? s('github'), 'resume'); break;
      case 'company': set(bank.current_company ?? null, 'saved', 'current_company'); break;
      case 'link':
        if (!q.required) item.source = 'voluntary';
        break;
      default:
        if (VOLUNTARY.test(label)) item.source = q.required ? 'you' : 'voluntary';
        else if (CONSENT.test(label)) item.source = 'consent';
        else if (/linkedin/i.test(label)) set(s('linkedin'), 'resume');
        else if (/github|link to code|kaggle|hugging ?face/i.test(label)) set(s('github'), 'resume');
        else if (/website|portfolio|personal site/i.test(label)) set(s('portfolio') ?? s('github'), 'resume');
        else if (/authori[sz]ed to work|eligible to work|right to work|work permit/i.test(label)) {
          const c = countryIn(label, jobLocation);
          set(c && workCountries.length ? (workCountries.includes(c) ? 'Yes' : 'No') : null, 'setup');
        } else if (/sponsor/i.test(label)) {
          const c = countryIn(label, jobLocation);
          set(c && workCountries.length ? (workCountries.includes(c) ? 'No' : 'Yes') : null, 'setup');
        } else if (/current[^?]{0,20}\b(ctc|salary|compensation|stipend|pay)\b/i.test(label)) {
          set(bank.current_pay ?? s('current_pay'), bank.current_pay ? 'saved' : 'draft', 'current_pay');
        } else if (/(years?|yrs)[^?]{0,25}experi|experi\w*[^?]{0,30}\b(years?|yrs)\b/i.test(label)) {
          set(yearsAnswer(s('experience_years'), q.options), 'draft', 'experience_years');
        } else if (/(expected|desired|target)[^?]{0,20}(ctc|salary|compensation|stipend|pay|ote)|(ctc|salary|compensation|stipend|pay) expectation|compensation expectations?/i.test(label)) {
          set(bank.expected_pay ?? null, 'saved', 'expected_pay');
        } else if (/notice period/i.test(label)) set(bank.notice_period ?? null, 'saved', 'notice_period');
        else if (/start date|available to start|earliest start|when can you (start|join)|joining date/i.test(label)) set(bank.start_date ?? null, 'saved', 'start_date');
        else if (/relocat/i.test(label)) set(s('relocate') === 'Not needed' ? 'Yes' : (bank.relocate ?? null), 'saved', 'relocate');
        else if (/graduat(ion|e)\b.*(date|year)|when (do|will) you graduate|year of (passing|graduation)|batch/i.test(label)) set(s('grad_year'), 'resume');
        else if (/\b(gpa|cgpa|grade point|percentage)\b/i.test(label)) set(s('gpa'), 'resume');
        else if (/\b(school|university|college|institute)\b/i.test(label) && q.kind === 'text') set(s('school'), 'resume');
        else if (/\bdegree\b/i.test(label) && q.kind === 'text') set(s('degree'), 'resume');
        else if (/(current|your) (city|location)|where are you (based|located)/i.test(label)) set(bank.current_city ?? s('current_city'), 'setup', 'current_city');
        else if (/(current|most recent|present|latest) (company|employer|organi[sz]ation)/i.test(label) && q.kind === 'text') {
          set(bank.current_company ?? null, 'saved', 'current_company');
        } else if (/why (do you want to|are you interested|this role|us)|why .* (company|team)|cover letter/i.test(label) && q.kind === 'textarea') {
          set(s('note'), 'draft', questionKey(label));
        }
    }

    // Anything left: maybe they answered this exact question before. Never for demographic questions: even a
    // required one is answered by the student on the form each time, not remembered and replayed.
    const demographic = q.role === 'eeo' || VOLUNTARY.test(label);
    if (item.value == null && item.source === 'you' && !demographic) {
      const k = questionKey(label);
      item.saveKey ??= k;
      if (bank[item.saveKey]) set(bank[item.saveKey], 'saved', item.saveKey);
      else if (bank[k]) set(bank[k], 'saved', k);
    }
    items.push(item);
  }
  return items;
}

/** Required fields we couldn't fill and the student hasn't answered yet (consent ones they tick in the form). */
export const stillNeeded = (items: FillItem[]) =>
  items.filter((i) => i.required && i.value == null && i.source !== 'file' && i.source !== 'consent');

/** Plain-language reason shown next to each prep row. */
export const SOURCE_LABEL: Record<FillSource, string> = {
  resume: 'from your resume',
  setup: 'from your setup',
  saved: 'you answered before',
  draft: 'draft from your resume: edit it',
  written: 'written for this job from your resume: read it, make it yours',
  file: 'attached for you',
  you: 'needs you',
  consent: 'you tick this yourself',
  voluntary: 'optional, left blank',
};

export const countryName = (code: string) => COUNTRIES[code] ?? code;

/** The display name of each ATS, for messages. */
export const ATS_NAME: Record<Ats, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' };
