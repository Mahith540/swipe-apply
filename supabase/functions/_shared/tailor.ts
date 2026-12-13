// Resume tailoring without AI and without invention.
// The student's own resume, re-ordered for one job: the skills the posting asks for come first, the most
// relevant projects lead, and inside every entry the bullets that prove those skills move to the top.
// Every line in the output is a line from the input. Nothing is added, reworded or dropped.

import { jobSignals, SIGNALS_VERSION, type JobSignals } from './match.ts';
import type { ParsedResume } from './parseResume.ts';
import { findSkills } from './skills.ts';

export interface TailorJob {
  title: string;
  description: string | null;
  company_name?: string;
  signals?: JobSignals | null;
}

export interface Evidence {
  skill: string;
  /** Where on the resume it shows up, e.g. "Wayfair" or "Campus Eats" or "Skills". */
  where: string[];
}

export interface Tailored {
  resume: ParsedResume;
  /** Skills the job wants that the resume has, in the job's order. */
  matched: string[];
  /** Skills the job wants that the resume doesn't mention. Shown to the student, never added. */
  missing: string[];
  /** For each matched skill, which entries prove it. */
  evidence: Evidence[];
}

const lower = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));

/** Stable sort: keeps the original order among equals (so ties stay in the student's order). */
function rank<T>(items: T[], score: (t: T) => number): T[] {
  return items
    .map((t, i) => ({ t, i, s: score(t) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.t);
}

export function tailorResume(resume: ParsedResume, job: TailorJob): Tailored {
  const sig = job.signals?.v === SIGNALS_VERSION ? job.signals : jobSignals(job);
  // What the job asks for, most important first: title skills, then required, then nice-to-have.
  const wanted: string[] = [];
  for (const s of [...sig.titleSkills, ...sig.required, ...sig.bonus]) if (!wanted.includes(s)) wanted.push(s);
  const weight = new Map<string, number>();
  wanted.forEach((s, i) => {
    const base = sig.titleSkills.includes(s) ? 3 : sig.required.includes(s) ? 2 : 1;
    weight.set(s.toLowerCase(), base + (wanted.length - i) / (wanted.length * 10)); // earlier = slightly heavier
  });
  const score = (text: string) => findSkills(text).reduce((n, s) => n + (weight.get(s.toLowerCase()) ?? 0), 0);
  const scoreAll = (lines: string[]) => lines.reduce((n, l) => n + score(l), 0);

  const mine = lower(resume.skills);
  const matched = wanted.filter((s) => mine.has(s.toLowerCase()) || resumeMentions(resume, s));
  const missing = wanted.filter((s) => !matched.includes(s));
  const want = lower(matched);

  const skillsFirst = (items: string[]) => rank(items, (s) => (want.has(s.toLowerCase()) ? weight.get(s.toLowerCase()) ?? 1 : 0));

  const experience = resume.experience.map((e) => ({ ...e, bullets: rank(e.bullets, score) })); // keep job order (dates)
  const projects = rank(
    resume.projects.map((p) => ({ ...p, bullets: rank(p.bullets, score) })),
    (p) => scoreAll([p.name, p.stack.join(', '), ...p.bullets]),
  );
  const skillGroups = rank(
    resume.skillGroups.map((g) => ({ ...g, items: skillsFirst(g.items) })),
    (g) => g.items.filter((s) => want.has(s.toLowerCase())).length,
  );

  const evidence: Evidence[] = matched.map((skill) => {
    const k = skill.toLowerCase();
    const has = (lines: string[]) => lines.some((l) => findSkills(l).some((s) => s.toLowerCase() === k));
    const where = [
      ...resume.experience.filter((e) => has([e.title ?? '', ...e.bullets])).map((e) => e.company),
      ...resume.projects.filter((p) => has([p.name, p.stack.join(', '), ...p.bullets]) || p.stack.some((s) => s.toLowerCase() === k)).map((p) => p.name),
    ];
    if (!where.length && mine.has(k)) where.push('Skills');
    return { skill, where };
  });

  return {
    resume: { ...resume, skills: skillsFirst(resume.skills), skillGroups, experience, projects },
    matched,
    missing,
    evidence,
  };
}

function resumeMentions(r: ParsedResume, skill: string): boolean {
  const k = skill.toLowerCase();
  const lines = [...r.experience.flatMap((e) => e.bullets), ...r.projects.flatMap((p) => [...p.stack, ...p.bullets])];
  return lines.some((l) => findSkills(l).some((s) => s.toLowerCase() === k) || l.toLowerCase() === k);
}

/** Every piece of text in a resume, for checking that tailoring never invents anything. */
export function resumeLines(r: ParsedResume): string[] {
  return [
    r.name, r.email, r.phone, r.location,
    ...r.links.map((l) => l.url),
    ...r.education.flatMap((e) => [e.school, e.degree, e.gpa, e.dates]),
    ...r.experience.flatMap((e) => [e.company, e.title, e.location, e.dates, ...e.bullets]),
    ...r.projects.flatMap((p) => [p.name, ...p.stack, ...p.bullets]),
    ...r.skills,
    ...r.skillGroups.flatMap((g) => [g.label, ...g.items]),
  ].filter((x): x is string => !!x);
}
