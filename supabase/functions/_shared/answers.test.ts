// node --test supabase/functions/_shared/answers.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerSheet, missingCount } from './answers.ts';
import { parseResume } from './parseResume.ts';

const resume = parseResume(`Priya Sharma Bengaluru, India | +91 98450 12345
Email: priya.s@example.com | linkedin.com/in/priyas | github.com/priyas
Education
Indian Institute of Technology Madras Chennai, India
Bachelor of Technology – Electrical Engineering; CGPA: 9.1/10 2022 – 2026
Skills
Python, MATLAB, PyTorch`);

const profile = { full_name: null, grad_year: 2026, locations: ['Bengaluru'], work_countries: ['IN'], open_abroad: true };
const blr = { title: 'ML Intern', company_name: 'Sarvam AI', location: 'Bengaluru, India', remote: false };
const get = (sheet: ReturnType<typeof answerSheet>, key: string) => sheet.find((a) => a.key === key)!;

test('contact, links and education come straight from the resume', () => {
  const s = answerSheet(blr, profile, resume, {});
  assert.equal(get(s, 'first_name').value, 'Priya');
  assert.equal(get(s, 'last_name').value, 'Sharma');
  assert.equal(get(s, 'email').value, 'priya.s@example.com');
  assert.equal(get(s, 'phone').value, '+91 98450 12345');
  assert.equal(get(s, 'linkedin').value, 'https://linkedin.com/in/priyas');
  assert.equal(get(s, 'school').value, 'Indian Institute of Technology Madras');
  assert.equal(get(s, 'gpa').value, '9.1/10');
  assert.equal(get(s, 'grad_year').value, '2026');
});

test('work authorization depends on the job’s country', () => {
  const home = answerSheet(blr, profile, resume, {});
  assert.equal(get(home, 'authorized').label, 'Authorized to work in India?');
  assert.equal(get(home, 'authorized').value, 'Yes');
  assert.equal(get(home, 'sponsorship').value, 'No');
  assert.equal(get(home, 'relocate').value, 'Not needed');
  const oldName = answerSheet({ ...blr, location: 'Bangalore' }, profile, resume, {});
  assert.equal(get(oldName, 'relocate').value, 'Not needed', 'Bangalore is Bengaluru');
  const us = answerSheet({ ...blr, location: 'New York, NY' }, profile, resume, {});
  assert.equal(get(us, 'authorized').label, 'Authorized to work in the US?');
  assert.equal(get(us, 'authorized').value, 'No');
  assert.equal(get(us, 'sponsorship').value, 'Yes');
});

test('never guesses: unknown stays empty and is counted', () => {
  const s = answerSheet({ ...blr, location: 'In-Office' }, { ...profile, work_countries: [] }, null, {});
  assert.equal(get(s, 'authorized').value, null);
  assert.equal(get(s, 'expected_pay').value, null);
  assert.equal(get(s, 'email').value, null);
  assert.ok(missingCount(s) >= 5);
  assert.ok(!s.some((a) => a.key === 'note'), 'no note without a name and matched skills');
});

test('saved answers fill the editable questions', () => {
  const s = answerSheet({ ...blr, location: 'Pune, India' }, profile, resume, { expected_pay: '₹40,000/month', relocate: 'Yes', start_date: 'Jan 2027' });
  assert.equal(get(s, 'expected_pay').value, '₹40,000/month');
  assert.equal(get(s, 'relocate').value, 'Yes');
  assert.equal(get(s, 'start_date').value, 'Jan 2027');
});

test('the draft note uses only resume facts', () => {
  const s = answerSheet(blr, profile, resume, {}, { matched: ['PyTorch', 'Python'] });
  const note = get(s, 'note').value!;
  assert.match(note, /Bachelor of Technology – Electrical Engineering at Indian Institute of Technology Madras/);
  assert.match(note, /PyTorch and Python/);
  assert.match(note, /Sarvam AI/);
});
