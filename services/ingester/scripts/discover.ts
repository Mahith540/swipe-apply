// Finds which companies post on a public job board we can read, and whether they hire in India.
//
//   node scripts/discover.ts                 # look up every company in candidates.txt, print what was found
//   node scripts/discover.ts --apply         # …and add the ones with jobs in India to companies.json
//   node scripts/discover.ts --only=Zepto    # one company
//
// For each name it tries a few board names (zepto, zepto-app…) on Greenhouse, Lever, Ashby and SmartRecruiters,
// through the same public feeds the collector reads. A board counts when it has at least one job in India
// (any level: fresher roles come and go); companies already in companies.json are skipped.
// Gentle on purpose: one request every 400 ms in total, and a 429 from a site pauses that site for a minute.

import { readFile, writeFile } from 'node:fs/promises';
import { fetchers, type Ats, type Company, type RawJob } from '../src/sources.ts';
import { classifyLevel, inCountries } from '../src/classify.ts';
import { slugsFor } from '../src/discovery.ts';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.find((a) => a.startsWith('--only='))?.slice(7).toLowerCase();
const GAP_MS = 400;
const COUNTRY = 'IN';

const here = new URL('.', import.meta.url);
const listFile = new URL('../companies.json', import.meta.url);

let last = 0;
const pausedUntil = new Map<string, number>();
async function polite<T>(site: string, fn: () => Promise<T>): Promise<T | null> {
  const wait = Math.max(0, last + GAP_MS - Date.now(), (pausedUntil.get(site) ?? 0) - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  try {
    return await fn();
  } catch (e) {
    const msg = (e as Error).message;
    if (/^429/.test(msg)) pausedUntil.set(site, Date.now() + 60_000);
    return null; // 404 and friends: no board by that name
  }
}

// Cheap "is there a board here?" checks, before reading the whole board.
const EXISTS: Record<Exclude<Ats, 'kula' | 'workday' | 'himalayas'>, (slug: string) => Promise<boolean>> = {
  greenhouse: async (s) => (await fetch(`https://boards-api.greenhouse.io/v1/boards/${s}`)).status === 200,
  lever: async (s) => {
    const r = await fetch(`https://api.lever.co/v0/postings/${s}?mode=json&limit=1`);
    if (r.status === 429) throw new Error('429');
    return r.status === 200;
  },
  ashby: async (s) => {
    const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${s}`);
    if (r.status === 429) throw new Error('429');
    return r.status === 200;
  },
  smartrecruiters: async (s) => {
    const r = await fetch(`https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=1`);
    if (r.status === 429) throw new Error('429');
    if (r.status !== 200) return false;
    return ((await r.json()).totalFound ?? 0) > 0;
  },
};

interface Found {
  name: string;
  ats: Ats;
  board_token: string;
  country?: string;
  jobs: number;
  india: number;
  fresher: number;
  sample: string[];
}

const existing: Company[] = JSON.parse(await readFile(listFile, 'utf8'));
const have = new Set(existing.map((c) => `${c.ats}:${c.board_token.toLowerCase()}`));
const haveNames = new Set(existing.map((c) => c.name.toLowerCase()));

const lines = (await readFile(new URL('candidates.txt', here), 'utf8'))
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const candidates = [...new Map(lines.map((l) => [slugsFor(l).name.toLowerCase(), slugsFor(l)])).values()].filter(
  (c) => !only || c.name.toLowerCase().includes(only),
);

const found: Found[] = [];
let checked = 0;
for (const c of candidates) {
  checked++;
  if (haveNames.has(c.name.toLowerCase())) continue;
  let hit: Found | null = null;
  for (const ats of Object.keys(EXISTS) as (keyof typeof EXISTS)[]) {
    for (const slug of c.slugs) {
      if (have.has(`${ats}:${slug}`)) continue;
      const exists = await polite(ats, () => EXISTS[ats](slug));
      if (!exists) continue;
      const company: Company = { name: c.name, ats, board_token: slug, ...(ats === 'smartrecruiters' ? { country: 'in' } : {}) };
      const raw = (await polite(ats, () => fetchers[ats](slug, company))) as RawJob[] | null;
      if (!raw) continue;
      const india = raw.filter((j) => inCountries(j.location, [COUNTRY], j.title));
      const fresher = india.filter((j) => classifyLevel(j));
      if (!hit || india.length > hit.india) {
        hit = { ...company, jobs: raw.length, india: india.length, fresher: fresher.length, sample: fresher.slice(0, 2).map((j) => j.title) };
      }
      break; // one board per site is enough
    }
    if (hit && hit.india) break; // found where they hire in India
  }
  if (hit && hit.india > 0) {
    found.push(hit);
    console.log(`+ ${hit.name.padEnd(24)} ${hit.ats.padEnd(15)} ${hit.board_token.padEnd(28)} ${String(hit.jobs).padStart(4)} jobs, ${hit.india} in India, ${hit.fresher} fresher${hit.sample.length ? `  e.g. ${hit.sample.join(' · ')}` : ''}`);
  } else if (process.env.VERBOSE) {
    console.log(`  ${c.name}: ${hit ? `${hit.ats}/${hit.board_token} has no India jobs` : 'no public board found'}`);
  }
  if (checked % 25 === 0) console.log(`  … ${checked}/${candidates.length} checked, ${found.length} found`);
}

console.log(`\n${found.length} of ${candidates.length} companies have a readable board with jobs in India; ${found.reduce((n, f) => n + f.fresher, 0)} fresher roles open right now.`);
await writeFile(new URL('discovered.json', here), JSON.stringify(found, null, 2) + '\n');

if (apply && found.length) {
  // Appended in the file's one-company-per-line style.
  const text = (await readFile(listFile, 'utf8')).trimEnd();
  const add = found.map((f) => `  ${JSON.stringify({ name: f.name, ats: f.ats, board_token: f.board_token, ...(f.country ? { country: f.country } : {}) }).replace(/^\{/, '{ ').replace(/\}$/, ' }').replace(/","/g, '", "').replace(/":"/g, '": "')}`);
  await writeFile(listFile, `${text.slice(0, -1).trimEnd()},\n${add.join(',\n')}\n]\n`);
  console.log(`Added ${found.length} companies to companies.json.`);
}
