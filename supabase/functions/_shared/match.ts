// Fit score: how well a job matches a student, with the reasons spelled out.
// Deterministic and explainable: every point comes from something visible on the resume or the posting.
// Shared by the app (cards) and, later, the server (ranking the feed).

import { findSkills } from './skills.ts';
import { SOFTWARE, streamFit, streamLabel, wantedStreams } from './streams.ts';

export interface Seeker {
  skills: string[];
  gradYear: number | null;
  remoteOk: boolean;
  /** Degree lines from the proofed resume, e.g. "B.S. in Computer Science". */
  degrees?: string[];
  /** Cities the student wants, as picked in onboarding ("Bengaluru", "Delhi NCR"). Empty = anywhere. */
  locations?: string[];
  /** ISO codes of countries they can work in without a visa, e.g. ["IN"]. Empty/missing = didn't say. */
  workCountries?: string[];
  /** Show jobs in other countries (they'd need a work visa)? null = didn't say. */
  openAbroad?: boolean | null;
  /** Legacy, US-only onboarding: needs visa sponsorship. Used only when workCountries is empty. */
  needsSponsorship?: boolean | null;
  /** Streams picked in setup ("backend", "data"…, or "resume" = match my resume). Empty/missing = no preference. */
  streams?: string[];
}

export interface JobLike {
  title: string;
  description: string | null;
  location?: string | null;
  remote: boolean;
  grad_years: number[];
  /** Precomputed by the ingester (see jobSignals). Optional: computed on the fly when missing. */
  signals?: JobSignals | null;
}

/**
 * Everything the scorer needs from a posting's text, which depends only on the job.
 * The ingester stores this in jobs.signals, so ranking a thousand jobs is set math, not regex.
 * Bump `v` whenever the extraction changes; older rows are then recomputed on the fly.
 */
export interface JobSignals {
  v: typeof SIGNALS_VERSION;
  titleSkills: string[];
  required: string[];
  bonus: string[];
  needsPhd: boolean;
  noSponsor: boolean;
  sponsors: boolean;
  track: string | null;
}
export const SIGNALS_VERSION = 2;

export interface Reason {
  ok: boolean;
  text: string;
}

export interface Fit {
  /** 0–99, or null when we know nothing about the seeker yet (no proofed resume). */
  score: number | null;
  /** Required skills the seeker has, title skills first. */
  matched: string[];
  /** Required skills the seeker doesn't list. */
  missing: string[];
  /** Nice-to-have skills the seeker has. */
  bonus: string[];
  reasons: Reason[];
}

const NICE_TO_HAVE = /\b(preferred|nice[- ]to[- ]have|bonus|a plus|is a plus|are a plus|desirable|familiarity with|exposure to|ideally)\b/i;
const PHD = /\bph\.?\s?d\b|\bdoctoral\b/i;
const PHD_OPTIONAL = /\b(bs|b\.s\.|ms|m\.s\.|bachelor'?s|master'?s)\s*(\/|or|,)\s*(ms|m\.s\.|master'?s\s*(\/|or)\s*)?ph\.?\s?d/i;

// Clearly non-engineering tracks, read from the job title. Used only when the resume itself is technical.
const TRACKS: [string, RegExp][] = [
  ['design', /\b(designer|design intern|ux|ui\/ux|visual design|product design|brand design|video edit\w*|graphic\w*|motion design|illustrat\w*)\b/i],
  ['sales', /\b(sales|account (executive|development|manager)|business development|bdr|sdr)\b/i],
  ['marketing', /\b(marketing|growth marketing|brand|content|social media|communications|pr)\b/i],
  ['people & recruiting', /\b(recruit\w*|talent|people (team|ops|partner)|hr\b|human resources)\b/i],
  ['finance & legal', /\b(finance|accounting|accountant|tax|treasury|legal|counsel|paralegal|compliance|company secretary|chartered accountant|ca articleship|audit)\b/i],
  ['operations', /\b(operations|ops intern|customer (experience|success|support)|support specialist|logistics|business intern|telecaller|tele caller|field (sales|executive))\b/i],
];
const ENGINEERING_TITLE = /\b(engineer\w*|developer|software|data|scientist|machine learning|ml|ai|research|technical|technology|systems?|security|platform|infrastructure|devops|sre|analytics?)\b/i;
const PROGRAMMING = new Set(['python', 'java', 'javascript', 'typescript', 'c++', 'c#', 'go', 'rust', 'kotlin', 'swift', 'ruby', 'scala', 'sql', 'react', 'node.js']);

// "won't sponsor" in all the ways postings say it.
const NO_SPONSOR =
  /\b(not able to|unable to|will not|won't|cannot|can't|can not|do not|does not|don't|doesn't|are not able to|is not able to)\s+(currently\s+)?(provide|offer|support|consider)?\s*(visa\s+|immigration\s+|work\s+authorization\s+)?sponsor|without\s+(the\s+need\s+for\s+)?(current\s+or\s+future\s+|future\s+)?(visa\s+|employer\s+|employment\s+)?sponsorship|\bno\s+(visa\s+)?sponsorship\b|sponsorship\s+(is\s+)?not\s+(available|offered|provided)/i;
const SPONSORS = /\b(we|will|can|able to)\s+(provide\s+|offer\s+)?(visa\s+)?sponsor(ship)?\b|\bsponsorship\s+(is\s+)?available\b|\bvisa sponsorship provided\b/i;

/** Spellings of the cities offered in onboarding, as they appear in job locations. */
export const CITY_ALIASES: Record<string, RegExp> = {
  Bengaluru: /\b(bengaluru|bangalore|blr)\b/i,
  Hyderabad: /\b(hyderabad|secunderabad)\b/i,
  Pune: /\bpune\b/i,
  'Delhi NCR': /\b(new delhi|delhi|ncr|gurugram|gurgaon|noida|greater noida|ghaziabad|faridabad)\b/i,
  Mumbai: /\b(mumbai|bombay|navi mumbai|thane|powai)\b/i,
  Chennai: /\b(chennai|madras)\b/i,
  Kolkata: /\b(kolkata|calcutta)\b/i,
  Ahmedabad: /\b(ahmedabad|gandhinagar|gift city)\b/i,
  Kochi: /\b(kochi|cochin|ernakulam)\b/i,
  Jaipur: /\bjaipur\b/i,
  Chandigarh: /\b(chandigarh|mohali|panchkula)\b/i,
  Coimbatore: /\bcoimbatore\b/i,
  Indore: /\bindore\b/i,
  Thiruvananthapuram: /\b(thiruvananthapuram|trivandrum|technopark)\b/i,
  Singapore: /\bsingapore\b/i,
  Dubai: /\b(dubai|abu dhabi)\b/i,
  Boston: /\b(boston|cambridge, ma|somerville)\b/i,
  'New York': /\b(new york|nyc|brooklyn|manhattan|jersey city)\b/i,
  'SF Bay Area': /\b(san francisco|bay area|oakland|san jose|palo alto|mountain view|menlo park|sunnyvale|santa clara|redwood city|san mateo|cupertino|foster city)\b/i,
  Seattle: /\b(seattle|bellevue|redmond|kirkland)\b/i,
  Austin: /\baustin\b/i,
  Chicago: /\bchicago\b/i,
  'Los Angeles': /\b(los angeles|santa monica|culver city|irvine|costa mesa)\b/i,
  'Washington DC': /\b(washington,?\s*d\.?c\.?|arlington, va|reston|mclean)\b/i,
  Toronto: /\btoronto\b/i,
  London: /\blondon\b/i,
};
/** Countries offered in onboarding as "can work here without a visa", India first. */
export const WORK_COUNTRIES = ['IN', 'US', 'GB', 'CA', 'SG', 'AE', 'DE', 'IE', 'NL', 'AU', 'JP', 'FR'] as const;
/** ISO code → name used on cards. */
export const COUNTRIES: Record<string, string> = {
  IN: 'India', US: 'the US', GB: 'the UK', CA: 'Canada', SG: 'Singapore', AE: 'the UAE', DE: 'Germany',
  IE: 'Ireland', NL: 'the Netherlands', AU: 'Australia', JP: 'Japan', FR: 'France',
};
/** Other countries we only need to recognise (never offered as "can work in"). */
const OTHER_COUNTRIES: [string, string, RegExp][] = [
  ['KR', 'South Korea', /\b(korea|seoul)\b/i], ['MX', 'Mexico', /\b(mexico|ciudad de méxico|guadalajara)\b/i],
  ['BR', 'Brazil', /\b(brazil|brasil|são paulo|sao paulo)\b/i], ['PL', 'Poland', /\b(poland|warsaw|kraków|krakow)\b/i],
  ['ES', 'Spain', /\b(spain|madrid|barcelona)\b/i], ['PT', 'Portugal', /\b(portugal|lisbon)\b/i],
  ['CH', 'Switzerland', /\b(switzerland|zurich|zürich|geneva)\b/i], ['IL', 'Israel', /\b(israel|tel aviv)\b/i],
  ['TH', 'Thailand', /\b(thailand|bangkok)\b/i], ['PH', 'the Philippines', /\b(philippines|manila)\b/i],
  ['CN', 'China', /\b(china|shanghai|beijing|shenzhen)\b/i], ['HK', 'Hong Kong', /\bhong kong\b/i],
  ['SE', 'Sweden', /\b(sweden|stockholm)\b/i], ['IS', 'Iceland', /\b(iceland|reykjav[ií]k)\b/i],
  ['DK', 'Denmark', /\b(denmark|copenhagen|aarhus)\b/i],
  ['NO', 'Norway', /\b(norway|oslo)\b/i],
  ['FI', 'Finland', /\b(finland|helsinki)\b/i],
  ['IT', 'Italy', /\b(italy|milan|rome)\b/i],
  ['AT', 'Austria', /\b(austria|vienna)\b/i],
  ['BE', 'Belgium', /\b(belgium|brussels)\b/i],
  ['CZ', 'Czechia', /\b(czech|prague)\b/i],
  ['RO', 'Romania', /\b(romania|bucharest)\b/i],
  ['HU', 'Hungary', /\b(hungary|budapest)\b/i],
  ['RS', 'Serbia', /\b(serbia|belgrade)\b/i],
  ['GR', 'Greece', /\b(greece|athens)\b/i],
  ['TR', 'Türkiye', /\b(turkey|türkiye|istanbul)\b/i],
  ['UA', 'Ukraine', /\b(ukraine|kyiv)\b/i],
  ['EE', 'Estonia', /\b(estonia|tallinn)\b/i],
  ['LT', 'Lithuania', /\b(lithuania|vilnius)\b/i],
  ['EG', 'Egypt', /\b(egypt|cairo)\b/i],
  ['ZA', 'South Africa', /\b(south africa|cape town|johannesburg)\b/i],
  ['NG', 'Nigeria', /\b(nigeria|lagos)\b/i],
  ['KE', 'Kenya', /\b(kenya|nairobi)\b/i],
  ['AR', 'Argentina', /\b(argentina|buenos aires)\b/i],
  ['CL', 'Chile', /\b(chile|santiago)\b/i],
  ['CO', 'Colombia', /\b(colombia|bogot[aá]|medell[ií]n)\b/i],
  ['CR', 'Costa Rica', /\b(costa rica|san jos[eé], cr)\b/i],
  ['ID', 'Indonesia', /\b(indonesia|jakarta)\b/i],
  ['VN', 'Vietnam', /\b(vietnam|ho chi minh|hanoi)\b/i],
  ['MY', 'Malaysia', /\b(malaysia|kuala lumpur)\b/i],
  ['NZ', 'New Zealand', /\b(new zealand|auckland)\b/i],
  ['TW', 'Taiwan', /\b(taiwan|taipei)\b/i],
  ['SA', 'Saudi Arabia', /\b(saudi|riyadh)\b/i],
  ['QA', 'Qatar', /\b(qatar|doha)\b/i],
  ['PK', 'Pakistan', /\b(pakistan|karachi|lahore)\b/i],
  ['BD', 'Bangladesh', /\b(bangladesh|dhaka)\b/i],
  ['LK', 'Sri Lanka', /\b(sri lanka|colombo)\b/i],
];
for (const [code, name] of OTHER_COUNTRIES) COUNTRIES[code] ??= name;
const IN_PLACES = Object.entries(CITY_ALIASES).slice(0, 14).map(([, re]) => re.source).join('|');
const US_STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const COUNTRY_RES: [string, { test(l: string): boolean }][] = [
  ['IN', new RegExp(`\\b(india|${IN_PLACES.replace(/\\b/g, '')}|karnataka|telangana|maharashtra|tamil nadu|haryana|uttar pradesh|kerala)\\b`, 'i')],
  // Case matters for "US" and state codes ("IN" is Indiana, "in" is a word), so this one has two parts.
  ['US', {
    test: (l: string) =>
      new RegExp(`\\bUSA?\\b|,\\s*(${US_STATES})\\b(?!\\s*,\\s*([Ii]ndia|INDIA|[Cc]anada))`).test(l) ||
      /\b(united states|u\.s\.a?\.?|amer|new york|san francisco|seattle|boston|austin|chicago|los angeles|bay area|palo alto|mountain view|san mateo|atlanta|denver|pittsburgh|washington,? d\.?c)\b/i.test(l),
  }],
  ['GB', /\b(united kingdom|uk|england|scotland|london|manchester|edinburgh|cambridge, uk)\b/i],
  ['CA', /\b(canada|toronto|vancouver|montreal|waterloo|ottawa|calgary)\b/i],
  ['SG', /\bsingapore\b/i],
  ['AE', /\b(uae|united arab emirates|dubai|abu dhabi)\b/i],
  ['DE', /\b(germany|berlin|munich|münchen|hamburg|frankfurt|stuttgart)\b/i],
  ['IE', /\b(ireland|dublin)\b/i],
  ['NL', /\b(netherlands|amsterdam)\b/i],
  ['AU', /\b(australia|sydney|melbourne)\b/i],
  ['JP', /\b(japan|tokyo)\b/i],
  ['FR', /\b(france|paris)\b/i],
  ...OTHER_COUNTRIES.map(([code, , re]): [string, RegExp] => [code, re]),
];
/** Countries a job location names ("Bengaluru, India; Remote, US" → IN, US). Empty when we can't tell. */
export function jobCountries(location: string | null | undefined): string[] {
  if (!location) return [];
  return COUNTRY_RES.filter(([, re]) => re.test(location)).map(([c]) => c);
}

/** Does a job location fall in one of the student's cities? ("Bangalore" counts for "Bengaluru".) */
export const cityMatches = (city: string, location: string) =>
  (CITY_ALIASES[city] ?? new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')).test(location);

const listOf = (xs: string[], n = 3) => xs.slice(0, n).join(', ') + (xs.length > n ? ` +${xs.length - n}` : '');

/** Reads a posting once: skills it requires vs. calls a bonus, PhD, sponsorship and track. */
export function jobSignals(job: { title: string; description: string | null; company_name?: string }): JobSignals {
  const description = job.description ?? '';
  // Split into lines/bullets; skills on "nice to have" lines are bonus, the rest required.
  const lines = description.split(/\n|•|(?<=[.;])\s+(?=[A-Z])/).map((l) => l.trim()).filter(Boolean);
  const titleSkills = findSkills(job.title);
  const required = new Set<string>(titleSkills);
  const bonusSet = new Set<string>();
  for (const l of lines) for (const s of findSkills(l)) (NICE_TO_HAVE.test(l) ? bonusSet : required).add(s);
  for (const s of required) bonusSet.delete(s);
  // Figma's postings mention Figma, GitHub's mention GitHub: the employer's own name isn't a skill requirement.
  const company = (job.company_name ?? '').toLowerCase();
  if (company) {
    for (const set of [required, bonusSet]) for (const s of [...set]) if (company.includes(s.toLowerCase())) set.delete(s);
    for (let k = titleSkills.length - 1; k >= 0; k--) if (company.includes(titleSkills[k].toLowerCase())) titleSkills.splice(k, 1);
  }
  const noSponsor = NO_SPONSOR.test(description);
  return {
    v: SIGNALS_VERSION,
    titleSkills,
    required: [...required],
    bonus: [...bonusSet],
    needsPhd:
      PHD.test(job.title) ||
      (PHD.test(description) && !PHD_OPTIONAL.test(description) && /\b(require|must|pursuing|enrolled)\b[^.]{0,60}ph\.?\s?d/i.test(description)),
    noSponsor,
    sponsors: !noSponsor && SPONSORS.test(description),
    track: !ENGINEERING_TITLE.test(job.title) ? (TRACKS.find(([, re]) => re.test(job.title))?.[0] ?? null) : null,
  };
}

export function scoreJob(job: JobLike & { company_name?: string }, me: Seeker): Fit {
  const sig = job.signals?.v === SIGNALS_VERSION ? job.signals : jobSignals(job);
  const titleSkills = sig.titleSkills;
  const required = new Set(sig.required);
  const bonusSet = new Set(sig.bonus);

  const mine = new Set(me.skills.map((s) => s.toLowerCase()));
  const has = (s: string) => mine.has(s.toLowerCase());

  const req = [...required];
  const matched = [...titleSkills.filter(has), ...req.filter((s) => has(s) && !titleSkills.includes(s))];
  const missing = req.filter((s) => !has(s));
  const bonus = [...bonusSet].filter(has);

  const needsPhd = sig.needsPhd;
  const hasPhd = (me.degrees ?? []).some((d) => PHD.test(d));
  const gradKnown = job.grad_years.length > 0 && me.gradYear != null;
  const gradOk = gradKnown && job.grad_years.includes(me.gradYear!);

  const technical = me.skills.filter((s) => PROGRAMMING.has(s.toLowerCase())).length >= 2;
  const track = sig.track;
  // Streams the student picked replace the old "not engineering" guess.
  const stream = streamFit(job, wantedStreams(me.streams, me.skills));
  const offTrack = technical && !!track && !me.streams?.length;

  const wantsCities = me.locations?.length ? me.locations : null;
  const inCity = wantsCities && job.location ? wantsCities.find((c) => cityMatches(c, job.location!)) : undefined;
  // A remote job is done from wherever the student lives, so it's never "outside your cities".
  const outOfArea = !!wantsCities && !!job.location && !inCity && !job.remote;
  // Work authorization. With countries known: a job elsewhere needs a visa. Otherwise fall back to the old US flag.
  const canWork = me.workCountries?.length ? me.workCountries : null;
  const where = canWork ? jobCountries(job.location) : [];
  const abroad = !!canWork && where.length > 0 && !where.some((c) => canWork.includes(c));
  const abroadName = abroad ? (COUNTRIES[where[0]] ?? 'another country') : '';
  const notOpen = abroad && me.openAbroad === false;
  const needsVisa = canWork ? abroad && !notOpen : me.needsSponsorship === true;
  const noSponsor = needsVisa && sig.noSponsor;
  const sponsors = needsVisa && sig.sponsors;
  const visaUnknown = abroad && !notOpen && !sig.noSponsor && !sig.sponsors;

  const reasons: Reason[] = [];
  if (stream.kind === 'in' && stream.stream !== SOFTWARE) reasons.push({ ok: true, text: `Your stream: ${streamLabel(stream.stream)}` });
  if (stream.kind === 'out') reasons.push({ ok: false, text: `${streamLabel(stream.stream)}: outside your streams` });
  if (matched.length) reasons.push({ ok: true, text: `You have ${listOf(matched)}` });
  if (gradOk) reasons.push({ ok: true, text: `Hiring the class of ${me.gradYear}` });
  if (gradKnown && !gradOk) reasons.push({ ok: false, text: `Wants class of ${job.grad_years.join(' / ')}` });
  if (notOpen) reasons.push({ ok: false, text: `In ${abroadName}: you’d need a work visa` });
  if (noSponsor) reasons.push({ ok: false, text: abroad ? `In ${abroadName}, and won’t sponsor visas` : 'Says it won’t sponsor visas' });
  if (visaUnknown) reasons.push({ ok: false, text: `In ${abroadName}: needs a work visa` });
  if (needsPhd && !hasPhd) reasons.push({ ok: false, text: 'Asks for a PhD' });
  if (offTrack) reasons.push({ ok: false, text: `${/^[aeiou]/i.test(track!) ? "An" : "A"} ${track} role, not engineering` });
  if (missing.length) reasons.push({ ok: false, text: `Not on your resume: ${listOf(missing, 2)}` });
  if (bonus.length) reasons.push({ ok: true, text: `Bonus: ${listOf(bonus, 2)}` });
  if (inCity) reasons.push({ ok: true, text: `In ${inCity}` });
  if (outOfArea) reasons.push({ ok: false, text: 'Outside your cities' });
  if (sponsors) reasons.push({ ok: true, text: abroad ? `In ${abroadName}, sponsors visas` : 'Mentions visa sponsorship' });
  if (job.remote && me.remoteOk) reasons.push({ ok: true, text: 'Remote friendly' });
  if (!req.length && !bonusSet.size) reasons.push({ ok: true, text: 'No specific stack listed. Your fundamentals count.' });

  if (!me.skills.length) return { score: null, matched, missing, bonus, reasons: [] };

  // Coverage of required skills, judged against at most 8 of them (long laundry lists shouldn't sink everyone),
  // and pulled toward neutral when the posting names only one or two skills (1 of 1 isn't a sure thing).
  const PRIOR = 0.55;
  const WEIGHT = 1.5;
  const denom = Math.min(req.length, 8);
  const coverage = req.length ? (Math.min(matched.length, denom) + PRIOR * WEIGHT) / (denom + WEIGHT) : null;
  let score = 30;
  score += coverage == null ? 30 : 55 * coverage;
  score += bonusSet.size ? 8 * (bonus.length / bonusSet.size) : 4;
  if (gradKnown) score += gradOk ? 7 : -25;
  if (needsPhd && !hasPhd) score -= 30;
  if (offTrack) score -= 15;
  if (stream.kind === 'in') score += stream.stream === SOFTWARE ? 3 : 7;
  if (stream.kind === 'out') score -= 25;
  if (noSponsor) score -= 30;
  if (notOpen) score -= 45; // they said they won't move abroad: keep it near the bottom of the pile
  if (visaUnknown) score -= 14;
  if (inCity) score += 4;
  if (outOfArea) score -= 8;
  if (sponsors) score += 3;
  score = Math.max(5, Math.min(99, Math.round(score)));

  // Strongest positives first, then the most important problem, so the card's top 3 tell the story.
  const pos = reasons.filter((r) => r.ok);
  const neg = reasons.filter((r) => !r.ok);
  const ordered = [...pos.slice(0, 2), ...neg.slice(0, 1), ...pos.slice(2), ...neg.slice(1)];
  return { score, matched, missing, bonus, reasons: ordered };
}

/** Words for a score, printed under the number. */
export const fitLabel = (score: number) =>
  score >= 80 ? 'strong fit' : score >= 62 ? 'good fit' : score >= 45 ? 'worth a shot' : 'long shot';
