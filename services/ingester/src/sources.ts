// Fetchers for the public job-board APIs. None of these need a key.

export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'kula' | 'workday' | 'himalayas';

export interface Company {
  name: string;
  ats: Ats;
  board_token: string;
  /** SmartRecruiters and Workday: keep one country's postings (ISO code, e.g. "in"), for big global boards. */
  country?: string;
}

export interface RawJob {
  external_id: string;
  title: string;
  location: string | null;
  remote: boolean;
  description: string;
  apply_url: string;
  posted_at: string | null;
  employment_type: string | null; // the ATS's own label, if any
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  /** Job sites that list many employers (Himalayas): who is actually hiring. Boards leave these out. */
  company_name?: string;
  company_slug?: string;
  /** The site says the level (Himalayas' "Entry-level"); used when the title doesn't. */
  level_hint?: 'internship' | 'new_grad';
}

/**
 * What a source gave us. `partial` = it was cut short (rate limit, some postings unreadable), so a job missing
 * from it may well still be open and must not be closed on this run alone.
 */
export type Fetched = RawJob[] & { partial?: boolean };
const partial = (jobs: RawJob[], cut: boolean): Fetched => (cut ? Object.assign(jobs, { partial: true }) : jobs);

const UA = 'SwipeApply-Ingester/0.1';
const TIMEOUT_MS = 30_000;

/** One request with a time limit; a dropped connection or a server error gets one more try. */
async function request(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': UA, ...init.headers } });
      if (res.status < 500 || attempt) return res;
      await res.body?.cancel();
    } catch (e) {
      if (attempt) throw e;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function getJson(url: string): Promise<any> {
  const res = await request(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', bull: '•', middot: '·', hellip: '…', trade: '™', reg: '®', copy: '©', rarr: '→', eacute: 'é',
};
const decodeEntities = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? m;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    if (code === 160) return ' ';
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
  });

export function htmlToText(html: string): string {
  // Twice on purpose: Greenhouse sends its HTML escaped, with entities of its own inside.
  const decoded = decodeEntities(html);
  return decodeEntities(
    decoded
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/?[a-z!][^>]*>/gi, ''),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

const isRemote = (s: string | null | undefined) => !!s && /remote/i.test(s);

async function greenhouse(token: string): Promise<RawJob[]> {
  const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`);
  return (data.jobs ?? []).map((j: any): RawJob => ({
    external_id: String(j.id),
    title: j.title,
    location: j.location?.name ?? null,
    remote: isRemote(j.location?.name),
    description: htmlToText(j.content ?? ''),
    apply_url: j.absolute_url,
    posted_at: j.first_published ?? j.updated_at ?? null,
    employment_type: null,
    salary_min: null,
    salary_max: null,
    salary_currency: null,
  }));
}

async function lever(token: string): Promise<RawJob[]> {
  const data = await getJson(`https://api.lever.co/v0/postings/${token}?mode=json`);
  return (data ?? []).map((j: any): RawJob => ({
    external_id: j.id,
    title: j.text,
    location: j.categories?.location ?? null,
    remote: j.workplaceType === 'remote' || isRemote(j.categories?.location),
    description: j.descriptionPlain ?? htmlToText(j.description ?? ''),
    apply_url: j.applyUrl ?? j.hostedUrl,
    posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    employment_type: j.categories?.commitment ?? null,
    salary_min: j.salaryRange?.min ?? null,
    salary_max: j.salaryRange?.max ?? null,
    // "INR" + per-month-salary → "INR/mo", so the app can say "₹40k/mo" for stipends.
    salary_currency: j.salaryRange?.currency
      ? j.salaryRange.currency + (({ 'per-month-salary': '/mo', 'per-hour-wage': '/hr' } as Record<string, string>)[j.salaryRange.interval] ?? '')
      : null,
  }));
}

async function ashby(token: string): Promise<RawJob[]> {
  const data = await getJson(
    `https://api.ashbyhq.com/posting-api/job-board/${token}?includeCompensation=true`,
  );
  return (data.jobs ?? [])
    .filter((j: any) => j.isListed !== false)
    .map((j: any): RawJob => {
      const comp = j.compensation?.summaryComponents?.find(
        (c: any) => c.compensationType === 'Salary',
      );
      return {
        external_id: j.id,
        title: j.title,
        location: j.location ?? null,
        remote: !!j.isRemote || j.workplaceType === 'Remote',
        description: j.descriptionPlain ?? htmlToText(j.descriptionHtml ?? ''),
        apply_url: j.applyUrl ?? j.jobUrl,
        posted_at: j.publishedAt ?? null,
        employment_type: j.employmentType ?? null,
        salary_min: comp?.minValue ?? null,
        salary_max: comp?.maxValue ?? null,
        salary_currency: comp?.currencyCode ?? null,
      };
    });
}

// SmartRecruiters (Swiggy, Freshworks, Bosch India…). The list has no descriptions, so we fetch each posting,
// skipping the ones the board itself marks as senior. Capped so one huge board can't stall the run.
const SR_SENIOR = new Set(['mid_senior_level', 'director', 'executive']);
const SR_MAX_DETAILS = 300;

async function smartrecruiters(token: string, c?: Company): Promise<Fetched> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings`;
  const list: any[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const page = await getJson(`${base}?limit=100&offset=${offset}${c?.country ? `&country=${c.country}` : ''}`);
    list.push(...(page.content ?? []));
    if (!page.content?.length || list.length >= (page.totalFound ?? 0)) break;
  }
  const eligible = list.filter((p) => !SR_SENIOR.has(p.experienceLevel?.id));
  const wanted = eligible.slice(0, SR_MAX_DETAILS);
  let cut = eligible.length > wanted.length;
  const out: RawJob[] = [];
  for (let k = 0; k < wanted.length; k += 8) {
    const batch = await Promise.all(
      wanted.slice(k, k + 8).map((p) => getJson(`${base}/${p.id}`).catch(() => null)),
    );
    for (const d of batch) {
      if (!d) {
        cut = true;
        continue;
      }
      const sec = d.jobAd?.sections ?? {};
      const level = d.experienceLevel?.id;
      out.push({
        external_id: String(d.id),
        title: d.name,
        location: d.location?.fullLocation?.replace(/(,\s*)+,/g, ',') ?? null,
        remote: !!d.location?.remote,
        description: htmlToText(
          [sec.jobDescription?.text, sec.qualifications?.text, sec.additionalInformation?.text].filter(Boolean).join('\n'),
        ),
        apply_url: d.postingUrl ?? d.applyUrl,
        posted_at: d.releasedDate ?? null,
        employment_type:
          level === 'internship' ? 'Internship' : level === 'entry_level' ? 'Entry level' : (d.typeOfEmployment?.label ?? null),
        salary_min: null,
        salary_max: null,
        salary_currency: null,
      });
    }
  }
  return partial(out, cut);
}

// Kula (careers.kula.ai), an Indian ATS: Cashfree, slice, ACKO, MoEngage, CleverTap… It has no public API
// (robots.txt disallows /api/), but each public careers page embeds its jobs in the Next.js page data:
// `self.__next_f.push([1,"…"])` chunks holding rows "<id>:<json>\n" or "<id>:T<hex byte length>,<text>".
// Job descriptions are text rows referenced from the jobs array as "$<id>".
export function parseKulaPage(html: string): { jobs: any[]; text: (ref: unknown) => string } {
  const flight = Buffer.from(
    [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1]) as string).join(''),
  );
  const rows = new Map<string, string>();
  for (let p = 0; p < flight.length; ) {
    const colon = flight.indexOf(0x3a, p);
    if (colon < 0) break;
    const id = flight.subarray(p, colon).toString();
    if (!/^[0-9a-f]+$/.test(id)) {
      const nl = flight.indexOf(0x0a, p);
      if (nl < 0) break;
      p = nl + 1;
    } else if (flight[colon + 1] === 0x54 /* T */) {
      const comma = flight.indexOf(0x2c, colon);
      const len = parseInt(flight.subarray(colon + 2, comma).toString(), 16);
      rows.set(id, flight.subarray(comma + 1, comma + 1 + len).toString());
      p = comma + 1 + len;
    } else {
      const nl = flight.indexOf(0x0a, colon);
      const end = nl < 0 ? flight.length : nl;
      rows.set(id, flight.subarray(colon + 1, end).toString());
      p = end + 1;
    }
  }
  const str = flight.toString();
  const at = str.indexOf('{"jobs":[');
  if (at < 0) return { jobs: [], text: () => '' };
  // Bracket-match the array, skipping strings.
  let i = str.indexOf('[', at);
  const start = i;
  for (let depth = 0, inStr = false; i < str.length; i++) {
    const c = str[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) break;
  }
  const text = (ref: unknown) =>
    typeof ref === 'string' ? (ref.startsWith('$') ? (rows.get(ref.slice(1)) ?? '') : ref) : '';
  return { jobs: JSON.parse(str.slice(start, i + 1)), text };
}

async function kula(token: string): Promise<RawJob[]> {
  const res = await request(`https://careers.kula.ai/${token}`);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for careers.kula.ai/${token}`);
  const { jobs, text } = parseKulaPage(await res.text());
  const now = Date.now();
  return jobs
    .filter((j) => j.listed !== false && j.on_career_page !== false && !j.is_confidential && (!j.end_at || Date.parse(j.end_at) > now))
    .map((j): RawJob => {
      const offices: any[] = j.ats_job?.offices ?? [];
      return {
        external_id: String(j.id),
        title: String(j.title).trim(),
        location: offices.map((o) => o.location).filter(Boolean).join('; ') || null,
        remote: j.ats_job?.workplace === 'remote' || offices.some((o) => o.remote),
        description: htmlToText(text(j.ats_job?.job_description)),
        apply_url: `https://careers.kula.ai/${token}/${j.id}`,
        posted_at: j.launch_at ?? null,
        employment_type: j.ats_job?.work_type_name ?? j.ats_job?.employment_type ?? null,
        salary_min: null,
        salary_max: null,
        salary_currency: null,
      };
    });
}

// Workday career sites (NVIDIA, Salesforce, Walmart Global Tech…). Each site has a public JSON API behind its
// page: POST …/wday/cxs/<tenant>/<site>/jobs lists 20 postings at a time (with location facets), and GET
// …/wday/cxs/<tenant>/<site><externalPath> has one posting's description. board_token is "<tenant>.wd<N>/<site>",
// e.g. "nvidia.wd5/NVIDIAExternalCareerSite". Workday throttles hard (429), so every Workday request in a run
// goes through one queue with a pause between them, clearly senior titles are skipped before fetching details,
// and details are capped per company (intern and graduate titles first).
const WD_GAP_MS = 2000;
/** Waits after a 429 before trying again; after the last one the site is skipped for this run. */
const WD_BACKOFF_MS = [60_000, 120_000];
const WD_MAX_DETAILS = 40;
/** Read these first, so the cap never pushes an internship out. */
const WD_EARLY = /\b(intern\w*|graduate|grad|fresher|trainee|apprentice|campus|associate|entry|early career|university|(engineer|developer|analyst)\s*[-–]?\s*(i|1))\b/i;
const WD_SENIOR = /\b(senior|sr\.?|staff|principal|lead|manager|director|head|vp|avp|architect|ii|iii|iv|consultant)\b/i;
const COUNTRY_NAME: Record<string, RegExp> = { in: /^india$/i };
let wdChain: Promise<unknown> = Promise.resolve();

/** One Workday request at a time across the whole run; a 429 waits a minute, then two, then gives up. */
function wdFetch(url: string, init: RequestInit = {}): Promise<any> {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      await new Promise((r) => setTimeout(r, attempt ? WD_BACKOFF_MS[attempt - 1] : WD_GAP_MS));
      const res = await request(url, { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init.headers } });
      if (res.status === 429 && attempt < WD_BACKOFF_MS.length) continue;
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
      return res.json();
    }
  };
  const p = wdChain.then(run, run);
  wdChain = p.catch(() => {});
  return p;
}

/** The facet value for a country, wherever the site keeps it ("locationCountry", "Location_Country", custom names). */
export function workdayCountryFacet(facets: any[], country: string): { param: string; id: string } | null {
  const want = COUNTRY_NAME[country.toLowerCase()];
  if (!want) return null;
  const scan = (fs: any[] | undefined, param: string | null): { param: string; id: string } | null => {
    for (const f of fs ?? []) {
      if (f.facetParameter) {
        const hit = scan(f.values, f.facetParameter);
        if (hit) return hit;
      } else if (param && want.test(String(f.descriptor ?? '').trim())) return { param, id: f.id };
    }
    return null;
  };
  return scan(facets, null);
}

/** "Posted Today", "Posted 3 Days Ago", "Posted 30+ Days Ago" → an ISO date. */
export function workdayPosted(text: string | undefined, now = Date.now()): string | null {
  if (!text) return null;
  if (/today/i.test(text)) return new Date(now).toISOString();
  if (/yesterday/i.test(text)) return new Date(now - 86_400_000).toISOString();
  const n = text.match(/(\d+)\+?\s*days?/i);
  return n ? new Date(now - Number(n[1]) * 86_400_000).toISOString() : null;
}

async function workday(token: string, c?: Company): Promise<Fetched> {
  const [host, site] = token.split('/');
  const tenant = host.split('.')[0];
  const base = `https://${host}.myworkdayjobs.com/wday/cxs/${tenant}/${site}`;
  const list = (appliedFacets: Record<string, string[]>, offset: number) =>
    wdFetch(`${base}/jobs`, { method: 'POST', body: JSON.stringify({ appliedFacets, limit: 20, offset, searchText: '' }) });

  const first = await list({}, 0);
  let facets: Record<string, string[]> = {};
  if (c?.country) {
    const f = workdayCountryFacet(first.facets ?? [], c.country);
    if (!f) return []; // no postings in that country on this site
    facets = { [f.param]: [f.id] };
  }
  const postings: any[] = [];
  for (let offset = 0; offset < 400; offset += 20) {
    const page = offset === 0 && !c?.country ? first : await list(facets, offset);
    postings.push(...(page.jobPostings ?? []));
    if (!page.jobPostings?.length || postings.length >= (page.total ?? 0)) break;
  }
  const eligible = postings.filter((p) => p.externalPath && !WD_SENIOR.test(p.title ?? ''));
  let cut = eligible.length > WD_MAX_DETAILS;
  const wanted = eligible
    .sort((a, b) => Number(WD_EARLY.test(b.title ?? '')) - Number(WD_EARLY.test(a.title ?? '')))
    .slice(0, WD_MAX_DETAILS);

  const out: RawJob[] = [];
  for (const p of wanted) {
    const d = await wdFetch(`${base}${p.externalPath}`).catch(() => null);
    const j = d?.jobPostingInfo;
    if (!j) {
      cut = true;
      continue;
    }
    const where = [j.location, ...(j.additionalLocations ?? [])].filter(Boolean).join('; ') || p.locationsText || null;
    out.push({
      external_id: `${tenant}:${j.jobReqId ?? j.id ?? p.externalPath}`,
      title: j.title ?? p.title,
      location: where,
      remote: /remote/i.test(`${where ?? ''} ${j.remoteType ?? ''}`),
      description: htmlToText(j.jobDescription ?? ''),
      apply_url: j.externalUrl ?? `https://${host}.myworkdayjobs.com/en-US/${site}${p.externalPath}`,
      posted_at: j.startDate ? new Date(j.startDate).toISOString() : workdayPosted(p.postedOn),
      employment_type: j.timeType ?? null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
    });
  }
  return partial(out, cut);
}

/* ---------------- Himalayas: remote jobs open to India, from many employers ----------------
 * Their public search API (himalayas.app/api): entry-level, open to candidates in the country (worldwide roles
 * included), AI-training gig work left out. Terms: the Apply link stays theirs, unchanged; the app shows
 * "via Himalayas"; jobs that close are removed (the daily run marks anything not seen again as closed).
 * Slow on purpose: one request every 1.5 s, and a 429 ends the walk for the day with what we have. */
const HIM_GAP_MS = 1500;
const HIM_MAX_PAGES = 60;
/** At most this many roles per employer (newest first), so one company posting dozens can't fill the deck. */
const HIM_PER_COMPANY = 5;
/** Older than this, a remote listing is usually filled or stale. */
const HIM_MAX_AGE_DAYS = 45;
// Paid-per-task and commission work that slips through: not a first job.
const HIM_GIG = /\b(reviewer|annotat\w*|rater|transcri\w*|survey|freelance|commission[- ]only|per hour|\/hr\b|hourly|gig|ugc creator|brand ambassador|mystery shopper)\b/i;

export function himalayasLocation(restrictions: string[] | undefined): string {
  const r = restrictions ?? [];
  if (!r.length) return 'Remote (worldwide, open to India)';
  if (r.length === 1 && /india/i.test(r[0])) return 'Remote, India';
  return `Remote (open to India and ${r.length - 1} other ${r.length === 2 ? 'country' : 'countries'})`;
}

/** One Himalayas job → RawJob, or null when it isn't a real first job open to India. */
export function himalayasJob(j: any): RawJob | null {
  const r: string[] = j.locationRestrictions ?? [];
  if (r.length && !r.some((x) => /india/i.test(x))) return null;
  if (HIM_GIG.test(`${j.title} ${j.excerpt ?? ''}`)) return null;
  if (!['Full Time', 'Intern'].includes(j.employmentType)) return null;
  const annual = !j.salaryPeriod || j.salaryPeriod === 'annual';
  return {
    external_id: String(j.guid),
    title: String(j.title).trim(),
    location: himalayasLocation(r),
    remote: true,
    description: htmlToText(j.description ?? j.excerpt ?? ''),
    apply_url: j.applicationLink,
    posted_at: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null,
    employment_type: j.employmentType ?? null,
    salary_min: annual ? (j.minSalary ?? null) : null,
    salary_max: annual ? (j.maxSalary ?? null) : null,
    salary_currency: annual && (j.minSalary || j.maxSalary) ? (j.currency ?? null) : null,
    company_name: String(j.companyName ?? '').trim() || undefined,
    company_slug: j.companySlug ?? undefined,
    level_hint: j.employmentType === 'Intern' ? 'internship' : 'new_grad',
  };
}

async function himalayas(token: string): Promise<Fetched> {
  const country = token || 'IN';
  const seen = new Map<string, RawJob>();
  let cut = false;
  for (let page = 1; page <= HIM_MAX_PAGES; page++) {
    const url = `https://himalayas.app/jobs/api/search?country=${encodeURIComponent(country)}&seniority=Entry-level&ai_training=hide&sort=recent&page=${page}`;
    const res = await request(url, { headers: { Accept: 'application/json' } });
    if (res.status === 429) {
      cut = true; // their limit for the day: keep what we have
      break;
    }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    const jobs: any[] = (await res.json()).jobs ?? [];
    if (!jobs.length) break;
    for (const j of jobs) {
      const job = himalayasJob(j);
      if (job && job.apply_url) seen.set(job.external_id, job); // results can shift between pages
    }
    await new Promise((r) => setTimeout(r, HIM_GAP_MS));
  }
  return partial(himalayasPick([...seen.values()]), cut);
}

/** Fresh roles only, and a few per employer, newest first. */
export function himalayasPick(jobs: RawJob[], now = Date.now()): RawJob[] {
  const fresh = jobs
    .filter((j) => !j.posted_at || now - Date.parse(j.posted_at) <= HIM_MAX_AGE_DAYS * 86_400_000)
    .sort((a, b) => Date.parse(b.posted_at ?? '0') - Date.parse(a.posted_at ?? '0'));
  const per = new Map<string, number>();
  return fresh.filter((j) => {
    const k = (j.company_slug ?? j.company_name ?? '').toLowerCase();
    per.set(k, (per.get(k) ?? 0) + 1);
    return per.get(k)! <= HIM_PER_COMPANY;
  });
}

export const fetchers: Record<Ats, (token: string, company?: Company) => Promise<Fetched>> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  kula,
  workday,
  himalayas,
};
