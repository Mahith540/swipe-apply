// Greenhouse: read a job's application questions (public Job Board API) into the shared FormQuestion shape.
// applyForm.ts decides what goes in each field; greenhouseFill.ts types it into the real form in the app.

import type { Answer } from './answers.ts';
import { planAnswers, type FillItem, type FormQuestion, type Role } from './applyForm.ts';

export {
  countryName,
  matchOption,
  questionKey,
  SOURCE_LABEL,
  stillNeeded,
  type FillItem,
  type FillSource,
} from './applyForm.ts';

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

const ROLE: Record<string, Role> = {
  first_name: 'first_name', last_name: 'last_name', preferred_name: 'preferred_name', email: 'email', phone: 'phone',
  resume: 'resume', cover_letter: 'cover_letter', location: 'location',
};

/** A Greenhouse job's questions (custom and location) as FormQuestions; ids are the form's element ids. */
export function greenhouseQuestions(job: GhJob): FormQuestion[] {
  const out: FormQuestion[] = [];
  for (const q of [...job.questions, ...(job.location_questions ?? [])]) {
    for (const f of q.fields) {
      if (f.type === 'input_hidden') continue; // latitude / longitude: set by the location picker
      if (f.name === 'resume_text' || f.name === 'cover_letter_text') continue; // we attach a file instead
      const kind: FormQuestion['kind'] =
        f.name === 'location' ? 'location'
        : f.type === 'input_file' ? 'file'
        : f.type === 'textarea' ? 'textarea'
        : f.type === 'multi_value_single_select' ? 'select'
        : f.type === 'multi_value_multi_select' ? 'multiselect'
        : 'text';
      out.push({ name: f.name, label: q.label, required: q.required, kind, options: f.values?.map((v) => v.label), role: ROLE[f.name] });
    }
  }
  return out;
}

/** Greenhouse plan: its questions, answered by the shared planner. */
export function planFill(input: { job: GhJob; jobLocation: string | null; sheet: Answer[]; bank: Record<string, string>; workCountries: string[] }): FillItem[] {
  return planAnswers({ ...input, questions: greenhouseQuestions(input.job) });
}
