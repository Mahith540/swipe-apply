// node --test supabase/functions/_shared/forms.test.ts
// Lever and Ashby readers, the shared planner's safety rules, and the injected page scripts.
// Fixtures are trimmed copies of the real formats with made-up companies and people.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAnswers, type FormQuestion } from './applyForm.ts';
import { ashbyQuestions } from './ashby.ts';
import { buildFormFillScript } from './formFill.ts';
import { canFill, formPageUrl, parseFormUrl } from './forms.ts';
import { leverQuestions } from './lever.ts';

const card = {
  fields: [
    { type: 'multiple-choice', text: 'Please select the option that best describes your gender:', required: true, options: [{ text: 'Male' }, { text: 'Female' }, { text: 'Prefer not to disclose' }] },
    { type: 'text', text: 'Notice Period (In days)', required: true },
    { type: 'dropdown', text: 'How did you get to know about this role?', required: true, options: [{ text: 'Linkedin' }, { text: 'Naukri' }] },
    { type: 'multiple-select', text: 'Languages you speak', required: false, options: [{ text: 'English' }, { text: 'Hindi' }] },
    { type: 'multiple-choice', text: 'Do you consent to AI notetakers in interviews?', required: true, options: [{ text: 'Yes, I consent' }, { text: 'No' }] },
  ],
};
const enc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const LEVER_HTML = `
<ul><li class="application-question resume"><label><div class="application-label">Resume/CV<span class="required">✱</span></div>
<div class="application-field"><input id="resume-upload-input" name="resume" tabindex="-1" type="file"></div></label></li>
<li class="application-question"><label><div class="application-label">Full name<span class="required">✱</span></div><div class="application-field"><input type="text" name="name" required></div></label></li>
<li class="application-question"><label><div class="application-label">Email<span class="required">✱</span></div><div class="application-field"><input name="email" type="email" required></div></label></li>
<li class="application-question"><label><div class="application-label">Current location</div><div class="application-field"><input id="location-input" type="text" name="location"><input id="selected-location" type="hidden" name="selectedLocation"></div></label></li>
<li class="application-question"><label><div class="application-label">Current company <span class="required">✱</span></div><div class="application-field"><input type="text" name="org" required></div></label></li>
<li class="application-question"><label><div class="application-label">LinkedIn URL</div><div class="application-field"><input type="text" name="urls[LinkedIn]"></div></label></li>
<li class="application-question"><label><div class="application-label">Naukri URL</div><div class="application-field"><input type="text" name="urls[Naukri]"></div></label></li>
<li class="application-question"><label><div class="application-label">Gender</div><div class="application-field"><select name="eeo[gender]"><option value="">Select…</option><option value="Female">Female</option></select></div></label></li></ul>
<input type="hidden" value="${enc(JSON.stringify(card))}" name="cards[c-1][baseTemplate]">
<input type="hidden" name="accountId" value="x">`;

const ASHBY_JSON = {
  data: {
    jobPosting: {
      applicationForm: {
        sections: [
          {
            fieldEntries: [
              { isRequired: true, field: { path: '_systemfield_name', title: 'Full Name', type: 'String' } },
              { isRequired: true, field: { path: '_systemfield_email', title: 'Email', type: 'Email' } },
              { isRequired: true, field: { path: 'p-phone', title: 'Phone', type: 'Phone' } },
              { isRequired: true, field: { path: '_systemfield_location', title: 'Location', type: 'Location' } },
              { isRequired: true, field: { path: '_systemfield_resume', title: 'Resume', type: 'File' } },
              { isRequired: false, field: { path: 'p-cover', title: 'Cover Letter', type: 'File' } },
              { isRequired: true, field: { path: 'p-auth', title: 'Are you legally authorized to work in India?', type: 'Boolean' } },
              { isRequired: true, field: { path: 'p-heard', title: 'How did you hear about us?', type: 'ValueSelect', selectableValues: [{ label: 'LinkedIn', value: 'a' }, { label: 'Naukri', value: 'b' }] } },
              { isRequired: true, field: { path: 'p-privacy', title: 'Privacy Notice', type: 'MultiValueSelect', selectableValues: [{ label: 'Acknowledge/ Confirm', value: 'c' }] } },
              { isRequired: true, field: { path: 'p-why', title: 'Why do you want to work at Acme?', type: 'LongText' } },
            ],
          },
        ],
      },
    },
  },
};

const sheet = [
  ['full_name', 'Asha Rao'], ['email', 'asha@example.com'], ['phone', '+91 90000 00000'], ['linkedin', 'https://linkedin.com/in/asha'],
  ['current_city', 'Pune, Maharashtra'], ['note', 'I build backend services and want to work on payments.'],
].map(([key, value]) => ({ key, value, label: key, group: 'you' })) as unknown as Parameters<typeof planAnswers>[0]['sheet'];
const plan = (questions: FormQuestion[], bank: Record<string, string> = {}) =>
  planAnswers({ questions, jobLocation: 'Bengaluru, India', sheet, bank, workCountries: ['IN'] });
const byName = <T extends { name: string }>(items: T[], n: string): T => items.find((i) => i.name === n)!;

test('Lever: standard fields with roles, then each card question named cards[id][fieldN]', () => {
  const qs = leverQuestions(LEVER_HTML);
  assert.deepEqual(qs.map((q) => [q.name, q.role ?? null, q.kind, q.required]), [
    ['resume', 'resume', 'file', true],
    ['name', 'full_name', 'text', true],
    ['email', 'email', 'text', true],
    ['location', 'location', 'location', false],
    ['org', 'company', 'text', true],
    ['urls[LinkedIn]', 'linkedin', 'text', false],
    ['urls[Naukri]', 'link', 'text', false],
    ['eeo[gender]', 'eeo', 'select', false],
    ['cards[c-1][field0]', null, 'select', true],
    ['cards[c-1][field1]', null, 'text', true],
    ['cards[c-1][field2]', null, 'select', true],
    ['cards[c-1][field3]', null, 'multiselect', false],
    ['cards[c-1][field4]', null, 'select', true],
  ]);
  assert.equal(qs[1].label, 'Full name');
  assert.deepEqual(byName(qs, 'cards[c-1][field2]').options, ['Linkedin', 'Naukri']);
});

test('Ashby: field paths become names; system fields get roles; types map to kinds', () => {
  const qs = ashbyQuestions(ASHBY_JSON);
  assert.deepEqual(qs.map((q) => [q.name, q.role ?? null, q.kind]), [
    ['_systemfield_name', 'full_name', 'text'],
    ['_systemfield_email', 'email', 'text'],
    ['p-phone', 'phone', 'text'],
    ['_systemfield_location', 'location', 'location'],
    ['_systemfield_resume', 'resume', 'file'],
    ['p-cover', 'cover_letter', 'file'],
    ['p-auth', null, 'boolean'],
    ['p-heard', null, 'select'],
    ['p-privacy', null, 'multiselect'],
    ['p-why', null, 'textarea'],
  ]);
});

test('planner: what we know is filled, booleans answer Yes/No, the resume is attached', () => {
  const items = plan(ashbyQuestions(ASHBY_JSON), { 'q:how did you hear about us': 'Naukri' });
  assert.equal(byName(items, '_systemfield_name').value, 'Asha Rao');
  assert.equal(byName(items, '_systemfield_location').value, 'Pune, Maharashtra');
  assert.equal(byName(items, '_systemfield_resume').source, 'file');
  assert.equal(byName(items, 'p-auth').value, 'Yes');
  assert.equal(byName(items, 'p-heard').value, 'Naukri');
  assert.equal(byName(items, 'p-why').source, 'draft');
  assert.equal(byName(items, 'p-cover').source, 'voluntary');
});

test('planner: consent is never ticked and demographic answers are never filled or remembered', () => {
  const bank = { 'q:please select the option that best describes your gender': 'Female' };
  const items = plan(leverQuestions(LEVER_HTML), bank);
  const gender = byName(items, 'cards[c-1][field0]');
  assert.equal(gender.value, null); // even with an earlier answer on file
  assert.equal(gender.source, 'you'); // required: the student answers it on the form
  assert.equal(gender.saveKey, undefined); // and it is never saved for next time
  assert.equal(byName(items, 'eeo[gender]').source, 'voluntary');
  assert.equal(byName(items, 'cards[c-1][field4]').source, 'consent');
  assert.equal(byName(plan(ashbyQuestions(ASHBY_JSON)), 'p-privacy').source, 'consent');
});

test('planner: Lever current company and notice period come from saved answers', () => {
  const items = plan(leverQuestions(LEVER_HTML), { current_company: 'MIT Pune', notice_period: 'None, I am a student' });
  assert.equal(byName(items, 'org').value, 'MIT Pune');
  assert.equal(byName(items, 'cards[c-1][field1]').value, 'None, I am a student');
  assert.equal(byName(items, 'urls[Naukri]').source, 'voluntary');
});

test('URLs: each ATS apply link becomes its fillable form page', () => {
  const lv = parseFormUrl('lever', 'https://jobs.lever.co/meesho/7d9af9b5-c1c7-48ec-bbb5-9b25e49f6596/apply')!;
  assert.equal(formPageUrl(lv), 'https://jobs.lever.co/meesho/7d9af9b5-c1c7-48ec-bbb5-9b25e49f6596/apply');
  const eu = parseFormUrl('lever', 'https://jobs.eu.lever.co/acme/0b1f2c3d-1111-2222-3333-444455556666')!;
  assert.equal(formPageUrl(eu), 'https://jobs.eu.lever.co/acme/0b1f2c3d-1111-2222-3333-444455556666/apply');
  const ab = parseFormUrl('ashby', 'https://jobs.ashbyhq.com/sarvam/c0406fe0-c8c0-44aa-aa3e-b879f2bf1049')!;
  assert.equal(formPageUrl(ab), 'https://jobs.ashbyhq.com/sarvam/c0406fe0-c8c0-44aa-aa3e-b879f2bf1049/application');
  const gh = parseFormUrl('greenhouse', 'https://job-boards.greenhouse.io/stripe/jobs/8138044')!;
  assert.equal(formPageUrl(gh), 'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8138044');
  assert.equal(parseFormUrl('lever', 'https://example.com/careers'), null);
  assert.ok(canFill('ashby') && !canFill('kula'));
});

test('Lever and Ashby page scripts are plain, parseable page code that never press Submit', () => {
  const items = plan(ashbyQuestions(ASHBY_JSON));
  items[0].value = "O'Brien </script>";
  for (const ats of ['lever', 'ashby'] as const) {
    const src = buildFormFillScript(ats, items, { base64: 'JVBERi0=', name: 'Resume.pdf', type: 'application/pdf' });
    assert.doesNotThrow(() => new Function(src));
    assert.doesNotMatch(src, /submit\w*\.click|requestSubmit|\.submit\(|type=.?submit|captcha/i);
    assert.match(src, new RegExp(`^[\\s\\S]*\\("${ats}", \\[`));
  }
});

test('FamPay-style questions: current fixed CTC, years as ranges, open questions go to Claude', async () => {
  const { yearsAnswer } = await import('./applyForm.ts');
  assert.equal(yearsAnswer('12 months (internships)', ['1-4', '4-6', '6-8', '8+']), '1-4');
  assert.equal(yearsAnswer('0 (fresher)', ['1-4', '4-6', '8+']), '1-4'); // below every range: the lowest
  assert.equal(yearsAnswer('0 (fresher)', ['Fresher', '0-1', '1-3']), 'Fresher');
  assert.equal(yearsAnswer('5 months (internships)', ['0-1', '1-3', '3+']), '0-1');
  assert.equal(yearsAnswer('1.5 years', undefined), '1.5 years');
  const { planAnswers } = await import('./applyForm.ts');
  const { isDraftable } = await import('./draft.ts');
  const q = (label: string, kind = 'textarea', options?: string[]) => ({ name: label, label, kind, required: true, options }) as never;
  const sheet = [{ key: 'current_pay', label: '', value: '0 (student)', group: 'work' }, { key: 'experience_years', label: '', value: '12 months (internships)', group: 'work' }] as never;
  const plan = planAnswers({ questions: [q('What’s your current fixed CTC?'), q('Please indicate your experiece in number of years', 'select', ['1-4', '4-6']), q('What excites you about Fam?'), q('Please tell us about a project that you are most proud of. Include links if possible.')], jobLocation: 'Bangalore', sheet, bank: {}, workCountries: ['IN'] });
  assert.deepEqual(plan.map((i) => i.value), ['0 (student)', '1-4', null, null]);
  assert.deepEqual(plan.map((i) => isDraftable(i)), [false, false, true, true]);
});
