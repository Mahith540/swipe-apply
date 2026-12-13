// node --test services/ingester/test/classify.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyLevel, gradYears, inCountries, requiredYears } from '../src/classify.ts';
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

test('experienced hires are dropped even when the board calls them entry level (Bosch)', () => {
  assert.equal(classifyLevel(job('Developer : C++/ADAS', 'Experience\n• 3-7 Years\nSkills: C++', 'Entry level')), null);
  assert.equal(classifyLevel(job('Feature Owner', 'ADAS Feature Owner (FO) with 7 to 10 years of experience', 'Entry level')), null);
  assert.equal(classifyLevel(job('Process Associate', 'Experience :\n• CA Fresher, Minimum 3-5 Years’ experience in manufacturing')), null);
  assert.equal(classifyLevel(job('IN_RBAI_Senior Process Engineer Pick and Place', '', 'Entry level')), null);
  // an "intern" that wants years of work is not an internship for a student
  assert.equal(classifyLevel(job('AI Researcher Intern', '• 2-3 years of experience in Deep Learning')), null);
  // one year only when freshers are welcome too
  assert.equal(classifyLevel(job('Software Development Engineer 1', 'work experience of 1+ years')), null);
  assert.equal(classifyLevel(job('SDR', 'Freshers or candidates with up to 1 year of work experience', 'Entry level')), 'new_grad');
});

test('fresher roles stay', () => {
  assert.equal(classifyLevel(job('SDE I', '0-1 years in software development')), 'new_grad');
  assert.equal(classifyLevel(job('Associate - Motor Insurance', 'Experience: 0 months – 5 years | Freshers welcome')), 'new_grad');
  assert.equal(classifyLevel(job('Software Engineering Intern', 'We have been building for 12 years. Founded 25 years ago.')), 'internship');
  assert.equal(requiredYears('Our customers include 500+ companies; we process 2 years of data'), null);
  assert.equal(requiredYears('• 1–3 years in product analytics'), 1);
});
