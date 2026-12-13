// node --test services/ingester/test/classify.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyLevel, gradYears, inCountries } from '../src/classify.ts';
import type { RawJob } from '../src/sources.ts';

const job = (title: string, description = '', employment_type: string | null = null): RawJob => ({
  external_id: '1', title, description, employment_type, location: null, remote: false, apply_url: '', posted_at: null,
  salary_min: null, salary_max: null, salary_currency: null,
});

test('Indian entry-level titles', () => {
  for (const t of ['SDE 1', 'SDE-I', 'Software Development Engineer I', 'Associate SDE', 'Graduate Engineer Trainee', 'Software Engineer - Fresher', 'QA Engineer- 1', 'Management Trainee'])
    assert.equal(classifyLevel(job(t)), 'new_grad', t);
  for (const t of ['SDE 2', 'SDE-III', 'Senior Associate - Marketing', 'Cluster Head - Last Mile', 'AGM - Finance', 'Staff Engineer 1'])
    assert.equal(classifyLevel(job(t)), null, t);
});

test('entry level read from the posting text', () => {
  assert.equal(classifyLevel(job('Backend Engineer', 'Experience: 0-2 years. Strong in Java.')), 'new_grad');
  assert.equal(classifyLevel(job('Data Analyst', 'Freshers are welcome to apply.')), 'new_grad');
  assert.equal(classifyLevel(job('Software Engineer', 'Open to 2026 batch graduates.')), 'new_grad');
  assert.equal(classifyLevel(job('Backend Engineer', 'You have 2-4 years of experience.')), null);
  assert.equal(classifyLevel(job('Developer : C++', '', 'Entry level')), 'new_grad');
});

test('batch and passout years', () => {
  const y = new Date().getFullYear();
  assert.deepEqual(gradYears(job('SDE Intern', `Eligibility: ${y} and ${y + 1} batch only.`)), [y, y + 1]);
  assert.deepEqual(gradYears(job('Trainee', `B.Tech ${y + 1} passouts can apply.`)), [y + 1]);
  assert.deepEqual(gradYears(job('Trainee', `Year of passing: ${y}`)), [y]);
});

test('India only: Indian cities, states and "Remote - India" count; elsewhere and placeless do not', () => {
  const IN = ['IN'];
  for (const loc of ['Bengaluru', 'Bangalore, Karnataka', 'Remote - India', 'Gurugram, Haryana', 'Hyderabad, Telangana, India', 'Mumbai'])
    assert.ok(inCountries(loc, IN), loc);
  for (const loc of ['San Francisco, CA', 'London, UK', 'Remote', 'Singapore', null]) assert.ok(!inCountries(loc, IN), String(loc));
  assert.ok(!inCountries('In-Office', IN, 'Software Engineer Intern (2027) - London, UK'));
  assert.ok(inCountries('In-Office', IN, 'Software Engineer Intern - Bengaluru'));
  assert.ok(inCountries('London, UK', ['IN', 'GB']));
});
