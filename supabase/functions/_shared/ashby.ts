// Ashby: read a posting's application form into the shared FormQuestion shape.
// The hosted form (jobs.ashbyhq.com/{board}/{id}/application) is built in the browser from Ashby's public job
// board GraphQL endpoint; the same query gives us the fields. On the page each field's input has the field's
// `path` as its id, inside a `[data-field-path="{path}"]` wrapper.

import type { FormQuestion, FormTarget, Role } from './applyForm.ts';

/** Board and posting id from an Ashby URL (jobs.ashbyhq.com/{board}/{id}[/application]). */
export function parseAshbyUrl(url: string): FormTarget | null {
  const m = url.match(/jobs\.ashbyhq\.com\/([^/?#]+)\/([0-9a-f]{8}-[0-9a-f-]{27})/i);
  return m ? { ats: 'ashby', board: decodeURIComponent(m[1]), id: m[2] } : null;
}

export const ashbyFormUrl = (t: FormTarget) =>
  `https://jobs.ashbyhq.com/${encodeURIComponent(t.board)}/${encodeURIComponent(t.id)}/application`;

export const ASHBY_API = 'https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting';

/** The POST body for one posting's application form. */
export const ashbyQuery = (t: FormTarget) =>
  JSON.stringify({
    operationName: 'ApiJobPosting',
    variables: { organizationHostedJobsPageName: t.board, jobPostingId: t.id },
    query:
      'query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) { jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) { id title applicationForm { sections { title fieldEntries { ... on FormFieldEntry { id isRequired field } } } } } }',
  });

interface AshbyField {
  path: string;
  title: string;
  type: string;
  selectableValues?: { label: string; value: string }[];
}
interface AshbyEntry {
  isRequired?: boolean;
  field?: AshbyField;
}

const SYSTEM: Record<string, Role> = {
  _systemfield_name: 'full_name',
  _systemfield_email: 'email',
  _systemfield_resume: 'resume',
  _systemfield_location: 'location',
};

/** The application form's questions. Ashby's separate voluntary surveys (EEO) aren't requested at all. */
export function ashbyQuestions(json: unknown): FormQuestion[] {
  const posting = (json as { data?: { jobPosting?: { applicationForm?: { sections?: { fieldEntries?: AshbyEntry[] }[] } } } })?.data?.jobPosting;
  const out: FormQuestion[] = [];
  for (const sec of posting?.applicationForm?.sections ?? []) {
    for (const e of sec.fieldEntries ?? []) {
      const f = e.field;
      if (!f?.path) continue;
      const role: Role | undefined =
        SYSTEM[f.path] ?? (f.type === 'Phone' ? 'phone' : f.type === 'File' && /cover/i.test(f.title) ? 'cover_letter' : undefined);
      const kind: FormQuestion['kind'] =
        f.type === 'File' ? 'file'
        : f.type === 'LongText' ? 'textarea'
        : f.type === 'Boolean' ? 'boolean'
        : f.type === 'ValueSelect' ? 'select'
        : f.type === 'MultiValueSelect' ? 'multiselect'
        : f.type === 'Location' ? 'location'
        : 'text';
      out.push({
        name: f.path,
        label: (f.title ?? f.path).replace(/\s+/g, ' ').trim(),
        required: !!e.isRequired,
        kind,
        options: f.selectableValues?.map((v) => v.label),
        role,
      });
    }
  }
  return out;
}
