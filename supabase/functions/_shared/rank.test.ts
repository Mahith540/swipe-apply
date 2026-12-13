// node --test supabase/functions/_shared/rank.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobSignals, scoreJob, SIGNALS_VERSION, type Seeker } from './match.ts';
import { freshness, rankJobs, type RankableJob } from './rank.ts';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

const me: Seeker = { skills: ['Python', 'React', 'TypeScript', 'PostgreSQL'], gradYear: 2027, remoteOk: true };

let n = 0;
const job = (company: string, description: string, posted = 1, extra: Partial<RankableJob> = {}): RankableJob => ({
  id: `j${++n}`,
  company_name: company,
  title: 'Software Engineer Intern',
  description,
  remote: false,
  grad_years: [],
  posted_at: daysAgo(posted),
  ...extra,
});

const GREAT = 'You will build with React, TypeScript, Python and PostgreSQL.';
const OK = 'You will build with React and Go and Kubernetes and Terraform.';
const POOR = 'Deep experience with Rust, Kubernetes, Terraform, Scala and Kafka.';

test('precomputed signals score exactly like reading the text live', () => {
  for (const d of [GREAT, OK, POOR, 'Pursuing a PhD required. Python.', 'We are unable to sponsor visas. React.']) {
    const j = job('A', d, 2, { location: 'New York, NY' });
    const stored = JSON.parse(JSON.stringify(jobSignals(j))); // as it comes back from Postgres jsonb
    const seeker = { ...me, needsSponsorship: true, locations: ['Boston'] };
    assert.deepEqual(scoreJob({ ...j, signals: stored }, seeker), scoreJob(j, seeker));
  }
});

test('signals from an older version are ignored and recomputed', () => {
  const j = job('A', GREAT);
  const stale = { ...jobSignals(j), v: SIGNALS_VERSION - 1, required: ['COBOL'] } as never;
  assert.deepEqual(scoreJob({ ...j, signals: stale }, me), scoreJob(j, me));
});

test('best fit first', () => {
  const pile = rankJobs([job('A', POOR), job('B', GREAT), job('C', OK)], me, { now: NOW });
  assert.deepEqual(pile.map((r) => r.job.company_name), ['B', 'C', 'A']);
  assert.ok(pile[0].fit.score! > pile[1].fit.score!);
});

test('one company cannot flood the pile', () => {
  const jobs = [job('Big', GREAT), job('Big', GREAT), job('Big', GREAT), job('Big', GREAT), job('Small', GREAT, 10)];
  const order = rankJobs(jobs, me, { now: NOW }).map((r) => r.job.company_name);
  assert.ok(order.indexOf('Small') <= 2, order.join(','));
  assert.equal(order.length, 5);
});

test('fresh postings win ties; very old ones sink a little', () => {
  assert.equal(freshness(daysAgo(1), NOW), 5);
  assert.equal(freshness(daysAgo(90), NOW), -4);
  assert.equal(freshness(null, NOW), 0);
  const order = rankJobs([job('Old', GREAT, 80), job('New', GREAT, 1)], me, { now: NOW }).map((r) => r.job.company_name);
  assert.deepEqual(order, ['New', 'Old']);
});

test('no resume yet: newest first, still spread out', () => {
  const blank: Seeker = { skills: [], gradYear: null, remoteOk: true };
  const order = rankJobs([job('A', POOR, 20), job('B', GREAT, 2), job('C', OK, 5)], blank, { now: NOW }).map((r) => r.job.company_name);
  assert.deepEqual(order, ['B', 'C', 'A']);
});

test('limit is respected and nothing is duplicated', () => {
  const jobs = Array.from({ length: 50 }, (_, i) => job(`Co${i % 7}`, i % 2 ? GREAT : OK, i % 30));
  const pile = rankJobs(jobs, me, { now: NOW, limit: 12 });
  assert.equal(pile.length, 12);
  assert.equal(new Set(pile.map((r) => r.job.id)).size, 12);
});
