// Greenhouse autofill, part 1: read a job's application questions (public Job Board API) and decide what
// goes in each field, using only what the student told us. Part 2 (greenhouseFill.ts) types it into the
// real form inside the app; the student reviews and taps Greenhouse's own Submit button.
//
// Never filled for them: consent / privacy / NDA / "I certify" questions (their agreement, their tap),
// and voluntary demographic or EEO questions. Unknown required answers are left for the student.

import type { Answer } from './answers.ts';
import { COUNTRIES, jobCountries } from './match.ts';

export interface GhValue {
  label: string;
  value: number | string;
}
export interface GhField {
  name: string;
  type: 'input_text' | 'textarea' | 'input_file' | 'input_hidden' | 'multi_value_single_select' | 'multi_value_multi_select' | string;
  values?: GhValue[];
}
export interface GhQuestion {
  label: string;
  required: boolean;
  description?: string | null;
  fields: GhField[];
}
export interface GhJob {
  id: number;
  title: string;
  company_name?: string;
  questions: GhQuestion[];
  location_questions?: GhQuestion[];
  demographic_questions?: unknown;
  compliance?: unknown[];
}

export type FillSource = 'resume' | 'setup' | 'saved' | 'draft' | 'file' | 'you' | 'consent' | 'voluntary';

export interface FillItem {
  /** Form field name / element id, e.g. "first_name", "question_70881139", "resume". */
  name: string;
  label: string;
  required: boolean;
  kind: 'text' | 'textarea' | 'file' | 'select' | 'multiselect' | 'location';
  options?: string[];
  /** What we'll type or pick. null = nothing (the student fills it in the form or in the prep list). */
  value: string | null;
  source: FillSource;
  /** answers_bank key to save the student's answer under, so the next form fills it automatically. */
  saveKey?: string;
}

/** Board token and job id from a Greenhouse apply URL (job-boards / boards / ?gh_jid= on a company site). */
export function parseGreenhouseUrl(url: string, boardToken?: string | null): { board: string; id: string } | null {
  const m = url.match(/greenhouse\.io\/(?:embed\/job_app\?for=)?([^/?#]+)\/jobs\/(\d+)/i);
  if (m) return { board: m[1], id: m[2] };
  const gh = url.match(/[?&]gh_jid=(\d+)/i);
  if (gh && boardToken) return { board: boardToken, id: gh[1] };
  return null;
}

export const questionsUrl = (board: string, id: string) =>
  `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(id)}?questions=true`;
/**
 * Greenhouse's embeddable application form: just the form, always on greenhouse.io. The hosted job page
 * (job-boards.greenhouse.io/{board}/jobs/{id}) redirects to the company's own careers site for about half
 * of boards (Stripe, Airbnb, Okta…), where the form sits in a cross-site frame we can't fill.
 */
export const formUrl = (board: string, id: string) =>
  `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${encodeURIComponent(id)}`;

/** answers_bank key for a custom question, so the same question at another company reuses the answer. */
export const questionKey = (label: string) =>
  'q:' + label.toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);

const CONSENT = /\b(i (acknowledge|agree|consent|certify|confirm|understand)|privacy (notice|policy)|nda\b|non-disclosure|consent|terms|indicate your agreement|background (check|verification)|by (submitting|checking))/i;
const VOLUNTARY = /\b(gender|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|pronoun|transgender|demographic)/i;

/** Pick the option that means `answer` (exact, then starts-with, then a few common meanings). */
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
  job: GhJob;
  jobLocation: string | null;
  sheet: Answer[];
  bank: Record<string, string>;
  workCountries: string[];
}

export function planFill({ job, jobLocation, sheet, bank, workCountries }: PlanInput): FillItem[] {
  const s = (key: string) => sheet.find((a) => a.key === key)?.value ?? null;
  const items: FillItem[] = [];

  for (const q of [...job.questions, ...(job.location_questions ?? [])]) {
    const label = q.label.replace(/\s+/g, ' ').trim();
    for (const f of q.fields) {
      if (f.type === 'input_hidden') continue; // latitude / longitude: set by the location picker
      if (f.name === 'resume_text' || f.name === 'cover_letter_text') continue; // we attach a file instead
      const options = f.values?.map((v) => v.label);
      const kind: FillItem['kind'] =
        f.name === 'location' ? 'location'
        : f.type === 'input_file' ? 'file'
        : f.type === 'textarea' ? 'textarea'
        : f.type === 'multi_value_single_select' ? 'select'
        : f.type === 'multi_value_multi_select' ? 'multiselect'
        : 'text';
      const item: FillItem = { name: f.name, label, required: q.required, kind, options, value: null, source: 'you' };
      const set = (value: string | null, source: FillSource, saveKey?: string) => {
        const v = options?.length ? matchOption(options, value) : value;
        item.value = v;
        item.source = v != null ? source : 'you';
        if (saveKey) item.saveKey = saveKey;
      };

      if (f.name === 'resume') {
        item.value = 'Tailored resume (PDF)';
        item.source = 'file';
      } else if (f.name === 'cover_letter') {
        item.source = q.required ? 'you' : 'voluntary'; // a cover letter file is theirs to write
      } else if (f.name === 'first_name') set(s('first_name'), 'resume');
      else if (f.name === 'last_name') set(s('last_name'), 'resume');
      else if (f.name === 'preferred_name') item.source = 'voluntary';
      else if (f.name === 'email') set(s('email'), 'resume');
      else if (f.name === 'phone') set(s('phone'), 'resume');
      else if (f.name === 'location') set(bank.current_city ?? s('current_city'), 'setup', 'current_city');
      else if (VOLUNTARY.test(label)) item.source = 'voluntary';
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
      } else if (/current (ctc|salary|compensation|stipend)/i.test(label)) set(bank.current_pay ?? null, 'saved', 'current_pay');
      else if (/(expected|desired|target)[^?]{0,20}(ctc|salary|compensation|stipend|pay|ote)|(ctc|salary|compensation|stipend|pay) expectation/i.test(label)) {
        set(bank.expected_pay ?? null, 'saved', 'expected_pay');
      } else if (/notice period/i.test(label)) set(bank.notice_period ?? null, 'saved', 'notice_period');
      else if (/start date|available to start|earliest start|when can you (start|join)|joining date/i.test(label)) set(bank.start_date ?? null, 'saved', 'start_date');
      else if (/relocat/i.test(label)) set(s('relocate') === 'Not needed' ? 'Yes' : (bank.relocate ?? null), 'saved', 'relocate');
      else if (/graduat(ion|e)\b.*(date|year)|when (do|will) you graduate|year of (passing|graduation)|batch/i.test(label)) set(s('grad_year'), 'resume');
      else if (/\b(gpa|cgpa|grade point|percentage)\b/i.test(label)) set(s('gpa'), 'resume');
      else if (/\b(school|university|college|institute)\b/i.test(label) && kind === 'text') set(s('school'), 'resume');
      else if (/\bdegree\b/i.test(label) && kind === 'text') set(s('degree'), 'resume');
      else if (/(current|your) (city|location)|where are you (based|located)/i.test(label)) set(bank.current_city ?? s('current_city'), 'setup', 'current_city');
      else if (/why (do you want to|are you interested|this role|us)|why .* (company|team)|cover letter/i.test(label) && kind === 'textarea') {
        set(s('note'), 'draft', questionKey(label));
      }

      // Anything left: maybe they answered this exact question before.
      if (item.value == null && item.source === 'you') {
        const k = questionKey(label);
        item.saveKey ??= k;
        if (bank[k]) set(bank[k], 'saved', k);
      }
      items.push(item);
    }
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
  file: 'attached for you',
  you: 'needs you',
  consent: 'you tick this yourself',
  voluntary: 'optional, left blank',
};

export const countryName = (code: string) => COUNTRIES[code] ?? code;
