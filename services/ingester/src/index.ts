// Pulls internship / new-grad postings from public ATS boards into Supabase.
//
//   node src/index.ts --dry-run          # fetch + classify, print a summary, write nothing
//   node src/index.ts                    # upsert into Supabase (needs env, see .env.example)
//   node src/index.ts --only=stripe      # one company
//
// Only postings located in INGEST_COUNTRIES are kept (ISO codes, comma-separated; default "IN": SwipeApply is
// India-first). A posting counts when its location names one of them ("Bengaluru", "Remote - India", "Gurugram,
// Haryana"); remote or blank locations that name no country are skipped, since global boards mean the US by them.

import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { closeBefore, storable, STALE_DAYS } from './closing.ts';
import { fetchers, type Company } from './sources.ts';
import { classifyLevel, gradYears, inCountries } from './classify.ts';
// The same reader the app and the feed function use, so stored signals always agree with live scoring.
import { jobSignals } from '../../../supabase/functions/_shared/match.ts';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const only = [...args].find((a) => a.startsWith('--only='))?.slice(7);
const CONCURRENCY = 6;
const COUNTRIES = (process.env.INGEST_COUNTRIES || 'IN').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);

const companies: Company[] = JSON.parse(
  await readFile(new URL('../companies.json', import.meta.url), 'utf8'),
).filter((c: Company) => !only || c.board_token === only);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dryRun && (!url || !key)) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or pass --dry-run.');
  process.exit(1);
}
const db = dryRun ? null : createClient(url!, key!, { auth: { persistSession: false } });

let totalKept = 0;
let elsewhere = 0;
let signalMs = 0;
let skillCount = 0;
const failures: string[] = [];
/** Job sites that list many employers, each filed under its own company. */
const AGGREGATORS = new Set(['himalayas']);

async function ingest(c: Company) {
  const fetched = await fetchers[c.ats](c.board_token, c);
  const raw = storable(fetched);
  const levelled = raw.map((j) => ({ j, level: classifyLevel(j) })).filter((x) => x.level !== null);
  const kept = levelled.filter((x) => inCountries(x.j.location, COUNTRIES, x.j.title));
  elsewhere += levelled.length - kept.length;
  totalKept += kept.length;
  const t0 = performance.now();
  const signals = new Map(kept.map(({ j }) => [j.external_id, jobSignals({ ...j, company_name: j.company_name ?? c.name })]));
  signalMs += performance.now() - t0;
  for (const sig of signals.values()) skillCount += sig.required.length + sig.bonus.length;
  console.log(
    `${c.name.padEnd(22)} ${c.ats.padEnd(10)} ${String(raw.length).padStart(4)} jobs → ${kept.length} student/new-grad in ${COUNTRIES.join('/')}${levelled.length > kept.length ? ` (${levelled.length - kept.length} elsewhere skipped)` : ''}`,
  );
  if (dryRun) {
    for (const { j, level } of kept.slice(0, 3)) {
      const sig = signals.get(j.external_id)!;
      console.log(`    · [${level}] ${j.company_name ? `${j.company_name}: ` : ''}${j.title} — ${j.location ?? ''}  {${sig.required.slice(0, 5).join(', ')}${sig.bonus.length ? ` | bonus: ${sig.bonus.slice(0, 3).join(', ')}` : ''}}`);
    }
    return;
  }

  // A job site with many employers (Himalayas) files each job under the company actually hiring.
  const aggregator = AGGREGATORS.has(c.ats);
  const companyIds = new Map<string, string>();
  const companyOf = async (name: string, token: string) => {
    if (companyIds.has(token)) return companyIds.get(token)!;
    const { data, error } = await db!
      .from('companies')
      .upsert({ name, ats: c.ats, board_token: token }, { onConflict: 'ats,board_token' })
      .select('id')
      .single();
    if (error) throw error;
    companyIds.set(token, data.id);
    return data.id as string;
  };
  const mainId = aggregator ? null : await companyOf(c.name, c.board_token);

  const now = new Date().toISOString();
  const rows = [];
  for (const { j, level } of kept) {
    const name = j.company_name ?? c.name;
    const id = mainId ?? (await companyOf(name, j.company_slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
    rows.push({
      company_id: id,
      company_name: name,
      ats: c.ats,
      external_id: j.external_id,
      title: j.title,
      level,
      location: j.location,
      remote: j.remote,
      description: j.description.slice(0, 20000),
      apply_url: j.apply_url,
      grad_years: gradYears(j),
      salary_min: j.salary_min,
      salary_max: j.salary_max,
      salary_currency: j.salary_currency,
      posted_at: j.posted_at,
      signals: signals.get(j.external_id),
      is_active: true,
      last_seen_at: now,
    });
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db!.from('jobs').upsert(rows.slice(i, i + 200), { onConflict: 'ats,external_id' });
    if (error) throw error;
  }
  // Anything we didn't see this run has been taken down: this company's jobs, or for a job site the site's.
  // Unless this run saw only part of the board: then a job gets a few days' grace (closeBefore).
  const close = db!.from('jobs').update({ is_active: false }).eq('is_active', true).lt('last_seen_at', closeBefore(now, fetched));
  const { error: closeErr } = await (aggregator || !mainId ? close.eq('ats', c.ats) : close.eq('company_id', mainId));
  if (closeErr) throw closeErr;
  if (companyIds.size) await db!.from('companies').update({ last_ingested_at: now }).in('id', [...companyIds.values()]);
}

const queue = [...companies];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      try {
        await ingest(c);
      } catch (e) {
        failures.push(`${c.name} (${c.ats}/${c.board_token}): ${(e as Error).message}`);
      }
    }
  }),
);

// Jobs no run has seen for days, whatever the reason: a company taken off the list, or a board that keeps failing.
if (db && !only) {
  const cutoff = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString();
  const { count, error } = await db.from('jobs').update({ is_active: false }, { count: 'exact' }).eq('is_active', true).lt('last_seen_at', cutoff);
  if (error) failures.push(`closing stale jobs: ${error.message}`);
  else if (count) console.log(`closed ${count} jobs not seen for ${STALE_DAYS} days`);
}

console.log(`\n${companies.length} companies, ${totalKept} student/new-grad postings in ${COUNTRIES.join('/')}${dryRun ? ' (dry run)' : ' upserted'}; ${elsewhere} elsewhere skipped.`);
console.log(`signals: ${(skillCount / Math.max(totalKept, 1)).toFixed(1)} skills per posting on average, ${Math.round(signalMs)} ms to read them all.`);
if (failures.length) {
  console.log(`\n${failures.length} failed:\n  ${failures.join('\n  ')}`);
  // One board being down is normal (renamed slug, rate limit); a quarter of them failing means something is broken.
  // In GitHub Actions, single failures show as warnings on the run instead of failing it.
  if (process.env.GITHUB_ACTIONS) for (const f of failures) console.log(`::warning title=Board failed::${f}`);
  if (failures.length > companies.length / 4) process.exitCode = 1;
}
