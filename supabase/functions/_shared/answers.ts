// The answer sheet for one application: the standard questions every form asks, answered only from
// what the student told us (proofed resume, onboarding, saved answers). Unknown stays unknown: we
// mark it "add this" instead of guessing, because a wrong answer goes out under their name.

import { cityMatches, COUNTRIES, jobCountries } from './match.ts';
import type { ParsedResume } from './parseResume.ts';

export interface SheetProfile {
  full_name: string | null;
  grad_year: number | null;
  locations: string[];
  work_countries: string[];
  open_abroad: boolean | null;
}

export interface SheetJob {
  title: string;
  company_name: string;
  location: string | null;
  remote: boolean;
}

export interface Answer {
  /** Stable id; for `editable` answers it's also the answers_bank question_key. */
  key: string;
  label: string;
  value: string | null;
  group: 'you' | 'links' | 'education' | 'work' | 'note';
  /** The student can type or change this one, and we save it for next time. */
  editable?: boolean;
  /** Short explanation shown under the answer, e.g. where it came from. */
  hint?: string;
}

/** answers_bank keys the sheet can save. */
export const BANK_KEYS = ['start_date', 'notice_period', 'expected_pay', 'current_pay', 'relocate', 'current_city', 'pronouns'] as const;

const first = (name: string) => name.split(/\s+/)[0];
const last = (name: string) => name.split(/\s+/).slice(1).join(' ');
const link = (r: ParsedResume | null, re: RegExp) => r?.links.find((l) => re.test(l.label) || re.test(l.url))?.url ?? null;
const withScheme = (u: string | null) => (u && !/^https?:\/\//i.test(u) ? `https://${u}` : u);

export function answerSheet(
  job: SheetJob,
  profile: SheetProfile,
  resume: ParsedResume | null,
  bank: Record<string, string>,
  opts: { matched?: string[] } = {},
): Answer[] {
  const name = resume?.name ?? profile.full_name ?? null;
  const edu = resume?.education.find((e) => e.degree) ?? resume?.education[0] ?? null;
  const gradYear = resume?.gradYear ?? profile.grad_year;
  const where = jobCountries(job.location);
  const country = where.length === 1 ? where[0] : null;
  const countryName = country ? (COUNTRIES[country] ?? country) : null;
  const canWork = profile.work_countries ?? [];
  const known = canWork.length > 0 && country != null;
  const authorized = known ? canWork.includes(country!) : null;

  const a: Answer[] = [
    { key: 'full_name', label: 'Full name', value: name, group: 'you' },
    { key: 'first_name', label: 'First name', value: name ? first(name) : null, group: 'you' },
    { key: 'last_name', label: 'Last name', value: name && last(name) ? last(name) : null, group: 'you' },
    { key: 'email', label: 'Email', value: resume?.email ?? null, group: 'you' },
    { key: 'phone', label: 'Phone', value: resume?.phone ?? null, group: 'you' },
    {
      key: 'current_city', label: 'Current city', value: bank.current_city ?? resume?.location ?? null, group: 'you', editable: true,
      hint: bank.current_city ? undefined : resume?.location ? 'From your resume' : undefined,
    },
    { key: 'linkedin', label: 'LinkedIn', value: withScheme(link(resume, /linkedin/i)), group: 'links' },
    { key: 'github', label: 'GitHub', value: withScheme(link(resume, /github/i)), group: 'links' },
    {
      key: 'portfolio', label: 'Website / portfolio',
      value: withScheme(resume?.links.find((l) => !/linkedin|github/i.test(l.label + l.url))?.url ?? null), group: 'links',
    },
    { key: 'school', label: 'College / university', value: edu?.school || null, group: 'education' },
    { key: 'degree', label: 'Degree', value: edu?.degree ?? null, group: 'education' },
    { key: 'grad_year', label: 'Graduation year', value: gradYear ? String(gradYear) : null, group: 'education' },
    { key: 'gpa', label: 'CGPA / GPA', value: edu?.gpa ?? null, group: 'education' },
    {
      key: 'authorized', label: countryName ? `Authorized to work in ${countryName}?` : 'Authorized to work in the job’s country?',
      value: authorized == null ? null : authorized ? 'Yes' : 'No', group: 'work',
      hint: authorized == null
        ? (country ? 'Set the countries you can work in (You → Edit setup)' : 'We couldn’t tell the job’s country from its location')
        : 'From your setup',
    },
    {
      key: 'sponsorship', label: 'Will you need visa sponsorship?',
      value: authorized == null ? null : authorized ? 'No' : 'Yes', group: 'work',
      hint: authorized == null ? undefined : 'Now or in the future, from your setup',
    },
    {
      key: 'relocate', label: 'Willing to relocate?', group: 'work', editable: true,
      value: job.remote || profile.locations.some((c) => cityMatches(c, job.location ?? '')) ? 'Not needed' : (bank.relocate ?? null),
    },
    { key: 'start_date', label: 'Earliest start date', value: bank.start_date ?? null, group: 'work', editable: true, hint: 'e.g. “Jan 2027” or “Immediately”' },
    { key: 'notice_period', label: 'Notice period', value: bank.notice_period ?? null, group: 'work', editable: true, hint: 'Students usually: “None, I’m a student”' },
    { key: 'expected_pay', label: 'Expected stipend / CTC', value: bank.expected_pay ?? null, group: 'work', editable: true, hint: 'e.g. “₹40,000/month” or “As per company norms”' },
  ];

  // A short "why me" note built only from resume facts. Shown as a draft the student edits.
  if (name && opts.matched?.length) {
    const study = edu?.degree ? `${edu.degree}${edu.school ? ` at ${edu.school}` : ''}` : edu?.school ?? null;
    const skills = opts.matched.slice(0, 3);
    const list = skills.length > 1 ? `${skills.slice(0, -1).join(', ')} and ${skills.at(-1)}` : skills[0];
    a.push({
      key: 'note', group: 'note', editable: true,
      label: `Why ${job.company_name}? (draft)`,
      hint: 'Built from your resume only. Edit it to sound like you.',
      value:
        `I’m ${study ? `studying ${study}` : 'a student'}${gradYear ? `, graduating in ${gradYear}` : ''}. ` +
        `The ${job.title} role matches what I’ve been building with ${list}, and I’d love to do that work at ${job.company_name}.`,
    });
  }
  return a;
}

/** How many answers still need the student. */
export const missingCount = (sheet: Answer[]) => sheet.filter((x) => x.value == null && x.group !== 'links').length;
