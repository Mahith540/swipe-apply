// Fetchers for the public job-board APIs. None of these need a key.

export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'kula';

export interface Company {
  name: string;
  ats: Ats;
  board_token: string;
  /** SmartRecruiters only: keep one country's postings (ISO code, e.g. "in"), for big global boards. */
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
}

const UA = 'SwipeApply-Ingester/0.1';

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ',
};

export function htmlToText(html: string): string {
  const decoded = html.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m);
  return decoded
    .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m)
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

async function smartrecruiters(token: string, c?: Company): Promise<RawJob[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings`;
  const list: any[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const page = await getJson(`${base}?limit=100&offset=${offset}${c?.country ? `&country=${c.country}` : ''}`);
    list.push(...(page.content ?? []));
    if (!page.content?.length || list.length >= (page.totalFound ?? 0)) break;
  }
  const wanted = list.filter((p) => !SR_SENIOR.has(p.experienceLevel?.id)).slice(0, SR_MAX_DETAILS);
  const out: RawJob[] = [];
  for (let k = 0; k < wanted.length; k += 8) {
    const batch = await Promise.all(
      wanted.slice(k, k + 8).map((p) => getJson(`${base}/${p.id}`).catch(() => null)),
    );
    for (const d of batch) {
      if (!d) continue;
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
  return out;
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
  const res = await fetch(`https://careers.kula.ai/${token}`, { headers: { 'User-Agent': UA } });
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

export const fetchers: Record<Ats, (token: string, company?: Company) => Promise<RawJob[]>> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  kula,
};
