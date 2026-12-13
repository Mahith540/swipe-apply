// node --test supabase/functions/_shared/greenhouse.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerSheet } from './answers.ts';
import { formUrl, matchOption, parseGreenhouseUrl, planFill, questionKey, stillNeeded, type GhJob } from './greenhouse.ts';
import { buildFillScript } from './greenhouseFill.ts';
import { parseResume } from './parseResume.ts';

const resume = parseResume(`Priya Sharma Bengaluru, India | +91 98450 12345
Email: priya.s@example.com | linkedin.com/in/priyas | github.com/priyas
Education
Indian Institute of Technology Madras Chennai, India
Bachelor of Technology – Electrical Engineering; CGPA: 9.1/10 2022 – 2026
Skills
Python, PyTorch`);
const profile = { full_name: null, grad_year: 2026, locations: ['Bengaluru'], work_countries: ['IN'], open_abroad: true };

// Shapes as the public Job Board API returns them (labels modelled on real Indian postings).
const yesNo = [{ label: 'Yes', value: 1 }, { label: 'No', value: 2 }];
const job: GhJob = {
  id: 1,
  title: 'SDE Intern',
  questions: [
    { label: 'First Name', required: true, fields: [{ name: 'first_name', type: 'input_text' }] },
    { label: 'Last Name', required: true, fields: [{ name: 'last_name', type: 'input_text' }] },
    { label: 'Email', required: true, fields: [{ name: 'email', type: 'input_text' }] },
    { label: 'Phone', required: true, fields: [{ name: 'phone', type: 'input_text' }] },
    { label: 'Resume/CV', required: true, fields: [{ name: 'resume', type: 'input_file' }, { name: 'resume_text', type: 'textarea' }] },
    { label: 'LinkedIn Profile', required: false, fields: [{ name: 'question_1', type: 'input_text' }] },
    { label: 'Are you legally authorized to work in India?', required: true, fields: [{ name: 'question_2', type: 'multi_value_single_select', values: yesNo }] },
    { label: 'Will you now or in the future require sponsorship for employment visa status (e.g. H-1B visa status)?', required: true, fields: [{ name: 'question_3', type: 'multi_value_single_select', values: yesNo }] },
    { label: 'What is your expected CTC?', required: true, fields: [{ name: 'question_4', type: 'input_text' }] },
    {
      label: 'What is the notice period in your current employment?', required: false,
      fields: [{ name: 'question_5', type: 'multi_value_single_select', values: [{ label: 'Available to join immediate', value: 1 }, { label: '30 days', value: 2 }] }],
    },
    { label: 'Do you have a relative/ family member working currently in Groww?', required: true, fields: [{ name: 'question_6', type: 'multi_value_single_select', values: yesNo }] },
    { label: 'I acknowledge that I have read the Candidate Privacy Notice', required: true, fields: [{ name: 'question_7', type: 'multi_value_single_select', values: [{ label: 'I acknowledge', value: 1 }] }] },
    { label: 'Link to code you wrote (GitHub, Kaggle, Hugging Face)', required: true, fields: [{ name: 'question_8', type: 'textarea' }] },
    { label: 'Gender', required: false, fields: [{ name: 'question_9', type: 'multi_value_single_select', values: [{ label: 'Female', value: 1 }] }] },
  ],
  location_questions: [
    { label: 'Latitude', required: true, fields: [{ name: 'latitude', type: 'input_hidden' }] },
    { label: 'Location', required: true, fields: [{ name: 'location', type: 'input_text' }] },
  ],
};

const plan = (bank: Record<string, string> = {}, location = 'Bengaluru, India') => {
  const sheet = answerSheet({ title: job.title, company_name: 'Groww', location, remote: false }, profile, resume, bank);
  return planFill({ job, jobLocation: location, sheet, bank, workCountries: ['IN'] });
};
const item = (items: ReturnType<typeof plan>, name: string) => items.find((i) => i.name === name)!;

test('urls: hosted boards and company pages with gh_jid', () => {
  assert.equal(formUrl('stripe', '8138044'), 'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8138044');
  assert.deepEqual(parseGreenhouseUrl('https://job-boards.greenhouse.io/hackerrank/jobs/8394096'), { board: 'hackerrank', id: '8394096' });
  assert.deepEqual(parseGreenhouseUrl('https://boards.greenhouse.io/groww/jobs/123?gh_src=x'), { board: 'groww', id: '123' });
  assert.deepEqual(parseGreenhouseUrl('https://www.rubrik.com/company/careers/job.8345283?gh_jid=8345283', 'rubrik'), { board: 'rubrik', id: '8345283' });
  assert.equal(parseGreenhouseUrl('https://www.rubrik.com/careers/job.1?gh_jid=1'), null);
});

test('standard fields come from the resume; the resume itself is attached, not pasted', () => {
  const p = plan();
  assert.equal(item(p, 'first_name').value, 'Priya');
  assert.equal(item(p, 'email').value, 'priya.s@example.com');
  assert.equal(item(p, 'phone').value, '+91 98450 12345');
  assert.equal(item(p, 'resume').source, 'file');
  assert.ok(!p.some((i) => i.name === 'resume_text' || i.name === 'latitude'));
  assert.equal(item(p, 'question_1').value, 'https://linkedin.com/in/priyas');
  assert.equal(item(p, 'question_8').value, 'https://github.com/priyas');
});

test('work authorization follows the country named in the question', () => {
  const p = plan();
  assert.equal(item(p, 'question_2').value, 'Yes'); // India, and they can work in India
  // The sponsorship question names no country, so the job's country decides: India → no sponsorship.
  assert.equal(item(p, 'question_3').value, 'No');
  const us = plan({}, 'New York, NY');
  assert.equal(item(us, 'question_3').value, 'Yes');
});

test('consent and voluntary questions are never answered for them', () => {
  const p = plan();
  assert.equal(item(p, 'question_7').source, 'consent');
  assert.equal(item(p, 'question_7').value, null);
  assert.equal(item(p, 'question_9').source, 'voluntary');
  assert.equal(item(p, 'question_9').value, null);
  assert.ok(!stillNeeded(p).some((i) => i.name === 'question_7'), 'consent is ticked in the form, not counted as missing');
});

test('unknown answers wait for the student; saved answers fill them next time', () => {
  const first = plan();
  const missing = stillNeeded(first).map((i) => i.name);
  assert.deepEqual(missing.sort(), ['question_4', 'question_6']);
  assert.equal(item(first, 'location').value, 'Bengaluru, India', 'city line from the resume');
  const k = questionKey('Do you have a relative/ family member working currently in Groww?');
  assert.equal(item(first, 'question_6').saveKey, k);
  const later = plan({ expected_pay: '₹40,000/month', current_city: 'Bengaluru', [k]: 'No', notice_period: 'None, I’m a student' });
  assert.equal(item(later, 'question_4').value, '₹40,000/month');
  assert.equal(item(later, 'question_6').value, 'No');
  assert.equal(item(later, 'question_5').value, 'Available to join immediate');
  assert.equal(item(later, 'location').value, 'Bengaluru');
  assert.deepEqual(stillNeeded(later), []);
});

test('options are matched by meaning, never invented', () => {
  assert.equal(matchOption(['Yes', 'No'], 'yes'), 'Yes');
  assert.equal(matchOption(['Yes, I am', 'No, I am not'], 'No'), 'No, I am not');
  assert.equal(matchOption(['Less than 30 days', '30 days'], 'Immediately'), 'Less than 30 days');
  assert.equal(matchOption(['Bachelors', 'Masters'], 'PhD'), null);
});

test('the injected script is plain, parseable page code that never presses Submit', () => {
  const src = buildFillScript(
    [{ name: 'first_name', label: 'First Name', required: true, kind: 'text', value: "O'Brien </script>", source: 'resume' }],
    { base64: 'JVBERi0=', name: 'Resume.pdf', type: 'application/pdf' },
  );
  assert.doesNotThrow(() => new Function(src)); // no bundler helpers, no syntax the page can't run
  assert.doesNotMatch(src, /submit\w*\.click|requestSubmit|\.submit\(|type=.?submit/i);
  assert.match(src, /"first_name"/);
});
