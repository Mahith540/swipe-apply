// node --test services/ingester/test/himalayas.test.ts
// Himalayas jobs (remote, open to India) and the board finder's name guesses. Made-up companies and jobs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { himalayasJob, himalayasLocation, himalayasPick, type RawJob } from '../src/sources.ts';
import { classifyLevel, inCountries } from '../src/classify.ts';
import { slugsFor } from '../src/discovery.ts';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const him = (over: Record<string, unknown> = {}) => ({
  guid: 'https://himalayas.app/companies/acme/jobs/frontend-intern',
  title: 'Frontend Intern',
  excerpt: 'Build React screens.',
  description: '<p>Build <b>React</b> screens with TypeScript.</p>',
  companyName: 'Acme',
  companySlug: 'acme',
  employmentType: 'Intern',
  locationRestrictions: ['India'],
  pubDate: Math.floor(NOW / 1000) - 86_400,
  applicationLink: 'https://himalayas.app/companies/acme/jobs/frontend-intern',
  minSalary: null,
  maxSalary: null,
  currency: 'INR',
  ...over,
});

test('a Himalayas job keeps its employer, its Apply link unchanged, and reads as in India', () => {
  const j = himalayasJob(him())!;
  assert.equal(j.company_name, 'Acme');
  assert.equal(j.apply_url, 'https://himalayas.app/companies/acme/jobs/frontend-intern');
  assert.equal(j.location, 'Remote, India');
  assert.equal(j.remote, true);
  assert.ok(inCountries(j.location, ['IN']));
  assert.equal(classifyLevel(j), 'internship');
});

test('worldwide roles count as open to India; roles limited to other countries are dropped', () => {
  assert.equal(himalayasLocation([]), 'Remote (worldwide, open to India)');
  assert.ok(inCountries(himalayasLocation([]), ['IN']));
  assert.ok(inCountries(himalayasLocation(['India', 'Nepal', 'Sri Lanka']), ['IN']));
  assert.equal(himalayasJob(him({ locationRestrictions: ['Germany', 'France'] })), null);
});

test('gig and paid-per-task work, and part-time listings, are left out', () => {
  assert.equal(himalayasJob(him({ title: 'Audiobook Reviewer - Fully Remote | Upto $20/hr' })), null);
  assert.equal(himalayasJob(him({ title: 'Data Annotation Specialist' })), null);
  assert.equal(himalayasJob(him({ employmentType: 'Part Time' })), null);
});

test('an entry-level role whose title says nothing still counts; a senior title does not', () => {
  const plain = himalayasJob(him({ title: 'Customer Success Associate', employmentType: 'Full Time' }))!;
  assert.equal(classifyLevel(plain), 'new_grad');
  const senior = himalayasJob(him({ title: 'Senior Backend Engineer', employmentType: 'Full Time' }))!;
  assert.equal(classifyLevel(senior), null);
});

test('only pay given per year is kept (hourly figures would read wrong as LPA)', () => {
  assert.equal(himalayasJob(him({ minSalary: 20, maxSalary: 25, salaryPeriod: 'hourly', currency: 'USD' }))!.salary_min, null);
  assert.equal(himalayasJob(him({ minSalary: 600000, maxSalary: 900000, currency: 'INR' }))!.salary_max, 900000);
});

test('stale roles are dropped, and one employer gets at most 5, newest first', () => {
  const day = 86_400_000;
  const mk = (company: string, age: number, i: number): RawJob =>
    ({ ...himalayasJob(him({ guid: `${company}-${i}`, companySlug: company, companyName: company }))!, posted_at: new Date(NOW - age * day).toISOString() });
  const jobs = [...Array.from({ length: 8 }, (_, i) => mk('flood', i + 1, i)), mk('other', 2, 0), mk('old', 50, 0)];
  const picked = himalayasPick(jobs, NOW);
  assert.equal(picked.filter((j) => j.company_slug === 'flood').length, 5);
  assert.deepEqual(picked.filter((j) => j.company_slug === 'flood').map((j) => j.external_id), ['flood-0', 'flood-1', 'flood-2', 'flood-3', 'flood-4']);
  assert.ok(picked.some((j) => j.company_slug === 'other'));
  assert.ok(!picked.some((j) => j.company_slug === 'old'));
});

test('board names to try for a company', () => {
  assert.deepEqual(slugsFor('Pine Labs | pinelabs').slugs, ['pinelabs', 'pine-labs']);
  assert.deepEqual(slugsFor("Lowe's").slugs, ['lowes']);
  assert.deepEqual(slugsFor('Tata 1mg | 1mg, tata1mg').slugs, ['1mg', 'tata1mg', 'tata-1mg']);
  assert.equal(slugsFor('Yellow.ai | yellowai, yellow').name, 'Yellow.ai');
});
