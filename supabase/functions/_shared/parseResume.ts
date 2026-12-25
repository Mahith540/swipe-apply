// Heuristic resume parser: plain text in, structured resume out.
// No AI and no dependencies, so it costs $0 and runs the same in Deno (edge function) and Node (tests).
// It only *reads* what is on the resume; nothing is inferred or invented.

export interface Link {
  label: string;
  url: string;
}
export interface Education {
  school: string;
  degree: string | null;
  gpa: string | null;
  gradYear: number | null;
  expected: boolean;
  dates: string | null;
  location?: string | null;
  /** Other lines under the entry, as written: "Relevant Courses: …", "Minor in …". */
  details?: string[];
}
export interface Experience {
  company: string;
  title: string | null;
  location: string | null;
  dates: string | null;
  /** "(6 months)", as written next to the dates. */
  duration?: string | null;
  bullets: string[];
}
export interface Project {
  name: string;
  stack: string[];
  /** The stack line exactly as written, e.g. "Llama 3.1 (Groq)" keeps its brackets. */
  stackText?: string | null;
  /** Text after a link label on the title line, e.g. "ISF Dubai 2025 Finalist (top of 10,000+)". */
  note?: string | null;
  /** "Jan 2025", as written on the title line. */
  dates?: string | null;
  bullets: string[];
}
export interface SkillGroup {
  label: string | null;
  items: string[];
  /** The line exactly as written ("AWS (2× Certified), Git & GitHub"); `items` are the canonical skills for matching. */
  text?: string;
}
/** A section the parser doesn't structure (certifications, achievements, activities, summary…), kept word for word. */
export interface ExtraSection {
  section: string;
  title: string;
  items: string[];
}
/**
 * Bumped when the parser starts keeping something it used to drop, so the app can re-read resumes parsed by an
 * older version (2: certifications and other sections, headings, course lines, durations, project notes;
 * 3: points on resumes whose PDF drops the "•", wrapped lines joined back, project dates).
 */
export const PARSER_VERSION = 3;

export interface ParsedResume {
  version: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: Link[];
  gradYear: number | null;
  education: Education[];
  experience: Experience[];
  projects: Project[];
  skills: string[];
  skillGroups: SkillGroup[];
  sections: string[];
  /** Each section's heading as the student wrote it, e.g. { skills: "Skills Summary" }. */
  headings?: Record<string, string>;
  extras?: ExtraSection[];
  warnings: string[];
}

import { canonicalSkill, findSkills } from './skills.ts';

export { canonicalSkill };

/* ------------------------------------------------------------------ patterns */

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:(?:${MONTH}\\s+)?(?:19|20)\\d{2}|present|current|now|ongoing)`;
const RANGE_RE = new RegExp(`(${DATE})\\s*(?:-|–|—|to)\\s*(${DATE})`, 'i');
const SINGLE_DATE_END_RE = new RegExp(`(?:expected\\s+)?(?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*$`, 'i');
const DURATION_RE = /\(\s*\d+\+?\s*(?:months?|mos?|years?|yrs?)\s*\)/i;
const BULLET_RE = /^\s*[•·▪◦●○■□➢►▸\-*–‣⁃◆◇♦❖➤→»✓✔\uf0b7\uf0a7\uf076\uf0d8\uf0fc]\s*/;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE_RE = /\+?\(?\d[\d\s().-]{7,}\d/g;
/** First phone-looking run with 10–15 digits (so years and date ranges don't count). */
function findPhone(s: string): string | null {
  for (const m of s.matchAll(PHONE_RE)) {
    const digits = m[0].replace(/\D/g, '').length;
    if (digits >= 10 && digits <= 15) return m[0].trim();
  }
  return null;
}
const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|dev|me|co|in|org|net|ai|app|xyz|tech|site|page|co\.in)(?:\/[^\s|,;]*)?/gi;
const SCHOOL_RE =
  /\b(university|college|institute|school|academy|polytechnic|iit|nit|iiit|bits|vit|srm|iisc|iiser|iim|vidyapeeth|vidyapith|vishwavidyalaya|mahavidyalaya)\b/i;
const DEGREE_RE =
  /\b(bachelor(?:'s)?|master(?:'s)?|b\.?\s?tech|m\.?\s?tech|b\.?\s?s\.?c?|m\.?\s?s\.?c?|b\.?\s?a\.?|m\.?\s?a\.?|b\.?\s?e\.?|m\.?\s?e\.?|b\.?\s?eng|ph\.?\s?d|mba|associate(?:'s)?|diploma|high school|a-levels?|bca|mca|bba|b\.?\s?com|m\.?\s?com|pgdm|dual degree|integrated m\.?\s?tech|class (?:x|xii|10|12)(?:th)?|(?:senior )?secondary|hsc|ssc|intermediate)\b/i;
// "GPA: 3.8/4", "CGPA - 8.6/10", "Percentage: 92.4%".
const GPA_RE = /\b(c?gpa|sgpa|cpi|grade|percentage|aggregate)\s*[:\-]?\s*(\d+(?:\.\d+)?)(\s*\/\s*\d+(?:\.\d+)?|\s*%)?/i;
const TITLE_RE =
  /\b(intern(ship)?|engineer|developer|analyst|assistant|scientist|manager|designer|researcher|associate|lead|consultant|fellow|specialist|coordinator|representative|technician|tutor|teaching|architect|founder|co-founder|president|officer|programmer|administrator|trainee|apprentice)\b/i;
const CITY_PREFIX = new Set(['new', 'san', 'los', 'las', 'salt', 'st.', 'saint', 'santa', 'fort', 'navi', 'greater', 'north', 'south', 'east', 'west']);

type Section =
  | 'header' | 'summary' | 'skills' | 'education' | 'experience' | 'projects'
  | 'certifications' | 'leadership' | 'coursework' | 'publications' | 'other';

const HEADINGS: [Section, RegExp][] = [
  ['summary', /^(professional\s+|career\s+)?(summary|profile|objective|about(\s+me)?)$/],
  ['skills', /^(technical\s+|key\s+|core\s+)?(skills?|competencies|technologies|tech(nical)?\s+stack|tools)(\s+(summary|&\s*tools|and\s+tools|&\s*interests|and\s+interests))?$/],
  ['education', /^(education|academics?|academic\s+background)(\s*&\s*training)?$/],
  ['experience', /^((work|professional|relevant|industry|internship)\s+)?(experience|employment(\s+history)?|work\s+history|internships?)$/],
  ['projects', /^((personal|academic|selected|technical|key|notable|side)\s+)?projects$/],
  ['certifications', /^(certifications?|licenses?|awards?|honou?rs|achievements?)(\s*(&|and)\s*(achievements?|awards?|honou?rs|certifications?))?$/],
  ['leadership', /^(leadership|activities|extra-?curriculars?|volunteer(ing|\s+experience)?|involvement)(\s*(&|and)\s*\w+)?$/],
  ['coursework', /^(relevant\s+)?coursework$/],
  ['publications', /^(publications?|research)$/],
];

function headingOf(line: string): Section | null {
  const t = line.trim().replace(/[:\s]+$/, '');
  if (!t || t.length > 42 || BULLET_RE.test(line) || /\d{4}/.test(t)) return null;
  const n = t.toLowerCase().replace(/\s+/g, ' ');
  for (const [sec, re] of HEADINGS) if (re.test(n)) return sec;
  return null;
}

/* ------------------------------------------------------------------ helpers */

/** Drops trailing link labels like "| Live", "| GitHub", "| Demo". */
const LINK_LABEL_RE = /\s*\|\s*(live|github|gitlab|link|demo|website|site|code|repo|source)\b(.*)$/i;
const dropLinkLabels = (s: string) => s.replace(LINK_LABEL_RE, '');
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s|,;–-]+|[\s|,;–-]+$/g, '').trim();
const isBullet = (l: string) => BULLET_RE.test(l);
const stripBullet = (l: string) => clean(l.replace(BULLET_RE, ''));
const years = (s: string) => [...s.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => Number(m[0]));

// What can end a location: a two-letter code (MA, UP), an Indian state or UT, a country, or "Remote".
// Anything else after a comma ("Intern, Swiggy", "Technology, Hyderabad") is part of the name, not a place.
const PLACE_TAIL = new RegExp(
  '^(?:remote|hybrid|' +
    [
      'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh', 'goa', 'gujarat', 'haryana', 'himachal pradesh',
      'jharkhand', 'karnataka', 'kerala', 'madhya pradesh', 'maharashtra', 'manipur', 'meghalaya', 'mizoram', 'nagaland',
      'odisha', 'orissa', 'punjab', 'rajasthan', 'sikkim', 'tamil nadu', 'telangana', 'tripura', 'uttar pradesh',
      'uttarakhand', 'west bengal', 'delhi', 'new delhi', 'ncr', 'delhi ncr', 'jammu and kashmir', 'jammu & kashmir',
      'ladakh', 'puducherry', 'pondicherry', 'chandigarh',
      'india', 'usa', 'united states', 'united states of america', 'uk', 'united kingdom', 'canada', 'germany', 'singapore',
      'uae', 'united arab emirates', 'australia', 'netherlands', 'ireland', 'france', 'japan',
    ].join('|') +
    ')(?:,\\s*(?:india|usa|us|uk))?$',
  'i',
);
const isPlaceTail = (s: string) => {
  const t = s.trim().replace(/\.$/, '');
  return /^[A-Z]{2}$/.test(t) || PLACE_TAIL.test(t);
};

/** "Bengaluru, Karnataka" or "Boston, MA" or "Remote" on a line of its own. */
function isLocationLine(s: string): boolean {
  const t = clean(s);
  if (/^(remote|hybrid)$/i.test(t)) return true;
  const m = t.match(/^((?:[A-Z][\w.'-]*\s+)?[A-Z][\w.'-]*),\s*(.+)$/);
  if (!m || t.length >= 45 || TITLE_RE.test(m[1]) || SCHOOL_RE.test(m[1]) || !isPlaceTail(m[2])) return false;
  // A two-word city only with a city prefix ("New York", "Navi Mumbai"); "Wayfair Boston, MA" is a company and its city.
  const words = m[1].split(/\s+/);
  return words.length === 1 || CITY_PREFIX.has(words[0].toLowerCase());
}

/** Splits "Acme Corp Boston, MA" into ["Acme Corp", "Boston, MA"]. */
function splitLocation(s: string): [string, string | null] {
  const m = s.match(/^(.*?)\s+((?:[A-Z][\w.'-]*\s+)?[A-Z][\w.'-]*,\s*([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+)?))\s*$/);
  if (!m || !isPlaceTail(m[3])) return [clean(s), null];
  let [, head, loc] = m;
  const words = loc.split(/\s+/);
  // Only allow a two-word city when the first word is a typical city prefix ("New York, NY").
  if (words.length >= 3 && !CITY_PREFIX.has(words[0].toLowerCase())) {
    head = `${head} ${words[0]}`;
    loc = words.slice(1).join(' ');
  }
  const city = loc.split(',')[0];
  if (TITLE_RE.test(city) || SCHOOL_RE.test(city)) return [clean(s), null];
  return [clean(head), clean(loc)];
}

function takeDates(line: string): { rest: string; dates: string | null } {
  const noDur = line.replace(DURATION_RE, ' ');
  const r = noDur.match(RANGE_RE);
  if (r) return { rest: clean(noDur.replace(r[0], ' ')), dates: clean(r[0]) };
  const s = noDur.match(SINGLE_DATE_END_RE);
  if (s && s.index! > 0) return { rest: clean(noDur.slice(0, s.index)), dates: clean(s[0]) };
  return { rest: clean(noDur), dates: null };
}

const hasDates = (l: string) => RANGE_RE.test(l) || (SINGLE_DATE_END_RE.test(l) && !isBullet(l));

/**
 * How long a line gets before the PDF wraps it: lines about this long that don't end a sentence carry on in the
 * next line. Set from the resume itself in parseResume (most lines in the body run to the right margin).
 */
let wrapAt = 90;
const wrapped = (raw: string) => raw.length >= wrapAt && !/[.!?]$/.test(raw.trim());
/** The rest of the line before it, not a new point: it starts mid-sentence, or the line before ran to the margin. */
const continues = (l: string, prevRaw: string) => /^[a-z(&,%]/.test(l) || wrapped(prevRaw);

/**
 * An entry's points, with wrapped lines joined back on. Many PDFs drop the "•" (Word and LaTeX often draw it as a
 * picture), so when no line has one, each line is a point of its own unless it continues the line before.
 */
function collectBullets(lines: string[]): string[] {
  const out: string[] = [];
  const marked = lines.some(isBullet);
  let prevRaw = '';
  for (const l of lines) {
    if (isBullet(l)) out.push(stripBullet(l));
    else if (!out.length) out.push(clean(l)); // a line before the first point is kept, not dropped
    else if (marked || continues(l, prevRaw)) out[out.length - 1] = clean(`${out[out.length - 1]} ${l}`);
    else out.push(clean(l));
    prevRaw = l;
  }
  return out.filter(Boolean);
}

/** Bulleted items with wrapped lines joined back on; a non-bulleted line on its own is an item too. */
function listItems(lines: string[]): string[] {
  const out: string[] = [];
  let lastWasBullet = false;
  let prevRaw = '';
  for (const l of lines) {
    if (isBullet(l)) { out.push(stripBullet(l)); lastWasBullet = true; }
    else if (lastWasBullet && out.length && /^[a-z(&,]/.test(l)) out[out.length - 1] = clean(`${out[out.length - 1]} ${l}`);
    else if (lastWasBullet && out.length && !/[.!?)]$/.test(out[out.length - 1])) out[out.length - 1] = clean(`${out[out.length - 1]} ${l}`);
    else if (!lastWasBullet && out.length && continues(l, prevRaw)) out[out.length - 1] = clean(`${out[out.length - 1]} ${l}`);
    else { out.push(clean(l)); lastWasBullet = false; }
    prevRaw = l;
  }
  return out.filter(Boolean);
}

function splitList(s: string): string[] {
  // Split on commas/bullets/pipes/semicolons, but not inside parentheses.
  const items: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && /[,•|;·]/.test(ch)) {
      items.push(cur);
      cur = '';
    } else cur += ch;
  }
  items.push(cur);
  return items.map((x) => clean(x.replace(/\(.*?\)/g, ''))).filter((x) => x && x.length <= 40);
}

/** "Git & GitHub" → ["Git", "GitHub"] when both halves are known skills. */
function expandItem(item: string): string[] {
  const parts = item.split(/\s+(?:&|and|\/)\s+|\s*\/\s*/);
  if (parts.length > 1 && parts.every((p) => canonicalSkill(p))) return parts.map((p) => canonicalSkill(p)!);
  const c = canonicalSkill(item);
  return [c ?? item];
}

/**
 * A project's name on a resume without bullet marks: short, no sentence punctuation at the end, not starting the
 * way points do ("Built…", "Designed…"), and not the wrapped end of the line before.
 */
function projectTitle(l: string, prevRaw: string): boolean {
  if (wrapped(prevRaw) || l.length > 60 || l.split(/\s+/).length > 8) return false;
  if (/[.!?,;:]$/.test(l) || !/^[A-Z0-9]/.test(l)) return false;
  return !/^([A-Z][a-z]+ed|Built|Led|Wrote|Ran|Made|Won|Set up|Ship(ped)?|Using|Used)\b/.test(l);
}

/* ------------------------------------------------------------------ main */

export function parseResume(raw: string): ParsedResume {
  const text = raw.replace(/\r/g, '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const warnings: string[] = [];
  // Where this resume's lines wrap: a bit under its longest lines (the 90th percentile, so one stray long line
  // doesn't set it), and never below 60 characters, so short lines are never taken for wrapped ones.
  const lens = lines.map((l) => l.length).sort((a, b) => a - b);
  wrapAt = Math.max(60, Math.round((lens[Math.floor(lens.length * 0.9)] ?? 90) * 0.82));

  if (text.replace(/\s/g, '').length < 200) {
    warnings.push('Very little text came out of this PDF. If it is a scanned image, export it again as a text PDF.');
  }

  // 1. Split into sections.
  const sections: Record<string, string[]> = { header: [] };
  const order: string[] = [];
  const headings: Record<string, string> = {};
  let cur: Section = 'header';
  for (const l of lines) {
    const h = headingOf(l);
    if (h) {
      cur = h;
      headings[cur] ??= clean(l).replace(/:$/, '');
      if (!sections[cur]) {
        sections[cur] = [];
        order.push(cur);
      }
      continue;
    }
    (sections[cur] ??= []).push(l);
  }
  const header = sections.header.length ? sections.header : lines.slice(0, 4);
  const headerText = header.join('\n');

  // 2. Contact.
  const email = text.match(EMAIL_RE)?.[0] ?? null;
  let phone: string | null = null;
  for (const l of header) if (!phone) phone = findPhone(l.replace(EMAIL_RE, ' '));

  const links: Link[] = [];
  const seen = new Set<string>();
  for (const m of headerText.replace(EMAIL_RE, ' ').matchAll(URL_RE)) {
    const url = m[0].replace(/[).]+$/, '');
    const key = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
    if (seen.has(key) || /^\d/.test(key)) continue;
    seen.add(key);
    const label = /linkedin\./i.test(url) ? 'LinkedIn' : /github\./i.test(url) ? 'GitHub' : /gitlab\./i.test(url) ? 'GitLab' : 'Website';
    links.push({ label, url: /^https?:/i.test(url) ? url : `https://${url}` });
  }

  // 3. Name + location from the first line.
  let name: string | null = null;
  let location: string | null = null;
  const first = header[0] ?? '';
  if (!EMAIL_RE.test(first.split('|')[0]) || first.split(/\s+/).length > 1) {
    const beforePipe = first.split('|')[0].replace(EMAIL_RE, '').replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 10 ? '' : m));
    const tokens = beforePipe.trim().split(/\s+/);
    const nameTokens: string[] = [];
    let cityAt = -1;
    for (let i = 0; i < tokens.length && nameTokens.length < 5; i++) {
      const t = tokens[i];
      // "Hyderabad," is a one-word city; "New York," pulls its prefix word back out of the name.
      if (t.endsWith(',')) {
        cityAt = i;
        if (nameTokens.length > 2 && CITY_PREFIX.has(nameTokens[nameTokens.length - 1].toLowerCase())) {
          nameTokens.pop();
          cityAt = i - 1;
        }
        break;
      }
      if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'-]*$/.test(t)) break;
      nameTokens.push(t);
    }
    if (nameTokens.length >= 2) {
      name = nameTokens.join(' ');
      if (name === name.toUpperCase()) name = name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      if (cityAt >= 0) {
        const rest = clean(tokens.slice(cityAt).join(' '));
        if (/^[A-Z][\w .'-]*,\s*[A-Z]/.test(rest) && rest.length < 40) location = rest;
      }
    }
  }
  // Otherwise a "Hyderabad, Telangana" piece of the contact line.
  if (!location) {
    for (const l of header) {
      const piece = l.split(/\s*[|·•]\s*/).find((x) => isLocationLine(x) && !/^(remote|hybrid)$/i.test(x.trim()));
      if (piece) { location = clean(piece); break; }
    }
  }
  if (!name) warnings.push('Could not find your name at the top.');
  if (!email) warnings.push('No email address found.');

  // 4. Education.
  const education: Education[] = [];
  for (const l of sections.education ?? []) {
    if (isBullet(l)) continue;
    if (SCHOOL_RE.test(l) && !DEGREE_RE.test(l.split(SCHOOL_RE)[0] ?? '')) {
      const { rest, dates } = takeDates(l);
      const [school, location] = splitLocation(rest);
      education.push({ school, degree: null, gpa: null, gradYear: null, expected: false, dates, location, details: [] });
    } else if (education.length) {
      const e = education[education.length - 1];
      let used = false;
      if (!e.degree && DEGREE_RE.test(l)) {
        const { rest, dates } = takeDates(l.replace(GPA_RE, ' ').replace(/;\s*$/, ''));
        e.degree = clean(rest.replace(/[;,]\s*$/, ''));
        e.dates ??= dates;
        used = true;
      }
      const g = l.match(GPA_RE);
      if (g && !e.gpa) e.gpa = `${g[2]}${g[3] ? g[3].replace(/\s/g, '') : ''}`;
      // Anything else under the entry ("Relevant Courses: …") is kept as written. A line that is only a GPA or
      // a graduation date isn't: those are already shown.
      const leftover = clean(takeDates(l.replace(GPA_RE, ' ')).rest.replace(/^(expected|batch(?: of)?|class of|graduating(?: in)?)\s*:?$/i, ''));
      if (!used && leftover.length > 2) (e.details ??= []).push(clean(l));
    } else if (DEGREE_RE.test(l)) {
      // Degree line before the school line.
      const { rest, dates } = takeDates(l);
      education.push({ school: '', degree: clean(rest), gpa: null, gradYear: null, expected: false, dates });
    }
  }
  const nowYear = new Date().getFullYear();
  for (const e of education) {
    const ys = years(e.dates ?? '').filter((y) => y <= nowYear + 7);
    e.gradYear = ys.length ? Math.max(...ys) : null;
    e.expected = /expected|anticipated|exp\.?/i.test(e.dates ?? '') || (e.gradYear != null && e.gradYear > nowYear);
  }
  // Also catch "Expected May 2027" sitting on its own line.
  for (const l of sections.education ?? []) {
    const m = l.match(new RegExp(`(?:expected|batch(?: of)?|class of|graduating(?: in)?)\\s*:?\\s+(?:${MONTH}\\s+)?((?:19|20)\\d{2})`, 'i'));
    if (m && education.length && !education.some((e) => e.gradYear === Number(m[1]))) {
      education[0].gradYear = Number(m[1]);
      education[0].expected = true;
    }
  }
  const gradYear =
    education.find((e) => e.expected)?.gradYear ??
    (education.length ? Math.max(...education.map((e) => e.gradYear ?? 0)) || null : null);
  if (!education.length) warnings.push('No education section found.');

  // 5. Experience (also used for leadership-style entries with dates).
  const experience = parseEntries(sections.experience ?? []);
  if (!sections.experience) warnings.push('No experience section found. That is fine for many students.');

  // 6. Projects.
  const projects: Project[] = [];
  const projLines = sections.projects ?? [];
  // No "•" anywhere in the section: points are told from project titles by their shape (see projectTitle).
  const projMarked = projLines.some(isBullet);
  let prevRaw = '';
  for (const l of projLines) {
    const before = prevRaw;
    prevRaw = l;
    if (isBullet(l)) {
      projects.at(-1)?.bullets.push(stripBullet(l));
      continue;
    }
    const p = projects.at(-1);
    if (p && !projMarked) {
      const titleLike = /\s[|–—]\s|\s-\s/.test(l) || hasDates(l) || /github\.com|gitlab\.com/i.test(l) || projectTitle(l, before);
      const items0 = splitList(l);
      const stackLike = !p.bullets.length && !p.stack.length && items0.length >= 2 &&
        items0.filter((i) => canonicalSkill(i.replace(/\s+\d[\d.]*$/, '')) || canonicalSkill(i)).length >= Math.ceil(items0.length / 3);
      if (!titleLike && !stackLike) {
        if (p.bullets.length && continues(l, before)) p.bullets[p.bullets.length - 1] = clean(`${p.bullets[p.bullets.length - 1]} ${l}`);
        else p.bullets.push(clean(l));
        continue;
      }
    }
    if (p && p.bullets.length) {
      // Wrapped bullet line vs. a new project title: titles start uppercase and the bullet before ended a sentence.
      // Most Indian resumes don't end bullets with a full stop, so a "Name | Stack" or dated line is always a new title.
      const prev = p.bullets[p.bullets.length - 1];
      const titleLike = /\s[|–—]\s|\s-\s/.test(l) || hasDates(l) || /github\.com|gitlab\.com/i.test(l);
      if (!titleLike && (/^[a-z(]/.test(l) || !/[.!?)]$/.test(prev))) {
        p.bullets[p.bullets.length - 1] = clean(`${prev} ${l}`);
        continue;
      }
    }
    const items = splitList(l);
    const known = items.filter((i) => canonicalSkill(i.replace(/\s+\d[\d.]*$/, '')) || canonicalSkill(i));
    if (p && !p.bullets.length && !p.stack.length && items.length >= 2 && known.length >= Math.ceil(items.length / 3)) {
      p.stack = items;
      p.stackText = clean(l);
      continue;
    }
    // "CampusCart – Marketplace | React, Node.js, PostgreSQL": the name, then its stack after the bar.
    const { rest: titleText, dates: projDates } = takeDates(l);
    // "| GitHub ISF Dubai 2025 Finalist": the label is a link we can't carry over; the words after it are kept.
    const note = clean(titleText.match(LINK_LABEL_RE)?.[2] ?? '') || null;
    const [head, ...tail] = dropLinkLabels(titleText).split(/\s+\|\s+/);
    const tailItems = splitList(tail.join(', '));
    const tailKnown = tailItems.filter((i) => canonicalSkill(i));
    const stack = tailItems.length && tailKnown.length >= Math.ceil(tailItems.length / 3) ? tailItems : [];
    projects.push({ name: clean(head), stack, stackText: stack.length ? clean(tail.join(' | ')) : null, note, dates: projDates, bullets: [] });
  }

  // 7. Skills: the skills section first, then project stacks, then well-known skills mentioned anywhere.
  const skillGroups: SkillGroup[] = [];
  for (const l of sections.skills ?? []) {
    const body = stripBullet(l);
    const m = body.match(/^([^:]{2,40}):\s*(.+)$/);
    const items = splitList(m ? m[2] : body).flatMap(expandItem);
    if (!items.length) continue;
    skillGroups.push({ label: m ? clean(m[1]) : null, items, text: clean(m ? m[2] : body) });
  }
  const skillSet = new Map<string, string>();
  const add = (s: string) => {
    const k = s.toLowerCase();
    if (!skillSet.has(k) && s.length > 0) skillSet.set(k, s);
  };
  skillGroups.forEach((g) => g.items.forEach(add));
  projects.forEach((p) => p.stack.flatMap(expandItem).forEach((s) => canonicalSkill(s) && add(canonicalSkill(s)!)));
  findSkills(text).forEach(add);
  const skills = [...skillSet.values()];

  // 8. Sections we don't structure, kept word for word so the tailored copy loses nothing.
  const extras: ExtraSection[] = [];
  for (const sec of order) {
    if (!['summary', 'certifications', 'leadership', 'coursework', 'publications', 'other'].includes(sec)) continue;
    const ls = sections[sec] ?? [];
    const items = sec === 'summary' ? [clean(ls.join(' '))] : listItems(ls);
    if (items.length && items[0]) extras.push({ section: sec, title: headings[sec], items });
  }
  if (!skills.length) warnings.push('No skills found. Add them below so we can match you to roles.');

  return {
    version: PARSER_VERSION,
    name,
    email,
    phone,
    location,
    links,
    gradYear,
    education,
    experience,
    projects,
    skills,
    skillGroups,
    sections: order,
    headings,
    extras,
    warnings,
  };
}

/** Experience-style entries: a header line with dates, an optional title line, then bullets. */
function parseEntries(lines: string[]): Experience[] {
  const out: Experience[] = [];
  let buf: string[] = [];
  const flush = () => {
    const e = out.at(-1);
    if (e) e.bullets.push(...collectBullets(buf));
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!isBullet(l) && hasDates(l)) {
      flush();
      const { rest, dates } = takeDates(l);
      const duration = l.match(DURATION_RE)?.[0] ?? null;
      const [headText, headLoc] = splitLocation(dropLinkLabels(rest));
      let location = headLoc;
      let company = headText;
      let title: string | null = null;
      // "Bengaluru, Karnataka" on its own line under the heading is where, not who.
      if (lines[i + 1] && isLocationLine(lines[i + 1])) location ??= clean(lines[++i]);
      const next = lines[i + 1];
      if (next && !isBullet(next) && !hasDates(next) && next.length < 90 && !isLocationLine(next)) {
        i++;
        const [nextText, nextLoc] = splitLocation(next);
        location ??= nextLoc;
        if (TITLE_RE.test(headText) && !TITLE_RE.test(nextText)) {
          title = headText;
          company = nextText;
        } else {
          title = nextText;
        }
      } else {
        // "Software Engineer Intern, Acme" or "Acme — Engineer" on one line.
        const parts = headText.split(/\s+(?:—|–|-|\||@|at)\s+|,\s+/);
        if (parts.length >= 2) {
          const ti = parts.findIndex((p) => TITLE_RE.test(p));
          if (ti >= 0) {
            title = parts[ti];
            company = parts.filter((_, j) => j !== ti).join(', ');
          }
        }
      }
      out.push({ company: clean(company), title: title && clean(title), location, dates, duration, bullets: [] });
    } else {
      buf.push(l);
    }
  }
  flush();
  return out;
}
