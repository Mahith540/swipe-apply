// node --test supabase/functions/_shared/pageFill.test.ts
// Forms read off the page by their labels (Kula, SmartRecruiters…). The fixture is the shape of a real Kula
// application form, with made-up answers.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAnswers } from './applyForm.ts';
import { PAGE_SCAN_SCRIPT, pageFillCall, pageQuestions, pageRole, type PageField } from './pageFill.ts';

const KULA: PageField[] = [
  { key: 'f1', label: 'Autofill from resume Save time by uploading your resume. (Only PDF or DOCX format supported)', kind: 'file', type: 'file', required: false },
  { key: 'f2', label: 'First name*', kind: 'text', type: 'text', name: 'info.first_name', required: true },
  { key: 'f3', label: 'Last name*', kind: 'text', type: 'text', name: 'info.last_name', required: true },
  { key: 'f4', label: 'Email*', kind: 'text', type: 'email', name: 'info.email', required: true },
  { key: 'f5', label: 'Phone*', kind: 'text', type: 'tel', name: 'phone', required: true },
  { key: 'f6', label: 'LinkedIn URL*', kind: 'text', type: 'url', name: 'info.linkedin_url', required: true },
  { key: 'f7', label: 'Github URL', kind: 'text', type: 'url', name: 'info.github_url', required: false },
  { key: 'f8', label: 'Search institution', kind: 'text', type: 'text', name: 'profile.education[0].institution', required: false },
  { key: 'f9', label: 'Start Date', kind: 'text', type: 'text', required: false },
  { key: 'f10', label: 'Title*', kind: 'text', type: 'text', name: 'profile.experience[0].title', required: true },
  { key: 'f11', label: 'Resume*', kind: 'file', type: 'file', name: 'resume', required: true },
  { key: 'f12', label: 'Cover Letter', kind: 'file', type: 'file', name: 'cover_letter', required: false },
  { key: 'f13', label: 'Are you based out of Bangalore?*', kind: 'radio', name: 'radio-1', options: ['Yes', 'No'], required: true },
  { key: 'f14', label: 'Why do you want to join us?*', kind: 'textarea', name: 'additional_info._1', required: true },
  { key: 'f15', label: 'I agree to the privacy policy', kind: 'checkbox', name: 'consent', required: true },
];

const sheet = [
  ['first_name', 'Asha'], ['last_name', 'Rao'], ['email', 'asha@example.com'], ['phone', '+919876543210'],
  ['linkedin', 'https://linkedin.com/in/asha'], ['github', 'https://github.com/asha'], ['note', 'A note.'],
].map(([key, value]) => ({ key, value })) as never;

test('fields are recognised from their type, name and label', () => {
  const role = (f: Partial<PageField>) => pageRole({ key: 'k', label: '', kind: 'text', required: false, ...f });
  assert.equal(role({ type: 'email', label: 'Where can we reach you?' }), 'email');
  assert.equal(role({ type: 'tel' }), 'phone');
  assert.equal(role({ label: 'Mobile number' }), 'phone');
  assert.equal(role({ name: 'firstName', label: 'Given' }), 'first_name');
  assert.equal(role({ label: 'Surname' }), 'last_name');
  assert.equal(role({ label: 'Full name' }), 'full_name');
  assert.equal(role({ label: 'LinkedIn profile' }), 'linkedin');
  assert.equal(role({ label: 'Current city' }), 'location');
  assert.equal(role({ kind: 'file', label: 'Upload your CV' }), 'resume');
  assert.equal(role({ kind: 'file', label: 'Cover letter' }), 'cover_letter');
  assert.equal(role({ label: 'Why us?' }), undefined);
});

test('a Kula form becomes questions; education and work history are left to the site', () => {
  const qs = pageQuestions(KULA);
  const keys = qs.map((q) => q.name);
  assert.ok(!keys.includes('f8') && !keys.includes('f9') && !keys.includes('f10'));
  assert.equal(qs.find((q) => q.name === 'f2')?.label, 'First name');
  assert.equal(qs.find((q) => q.name === 'f13')?.kind, 'select');
  assert.deepEqual(qs.find((q) => q.name === 'f13')?.options, ['Yes', 'No']);
  assert.equal(qs.find((q) => q.name === 'f11')?.role, 'resume');
});

test('planned like any other form: contact details filled, consent and open questions left as they should be', () => {
  const plan = planAnswers({ questions: pageQuestions(KULA), jobLocation: 'Bengaluru, India', sheet, bank: { 'q:are you based out of bangalore': 'Yes' }, workCountries: ['IN'] });
  const v = (k: string) => plan.find((i) => i.name === k);
  assert.equal(v('f2')?.value, 'Asha');
  assert.equal(v('f4')?.value, 'asha@example.com');
  assert.equal(v('f6')?.value, 'https://linkedin.com/in/asha');
  assert.equal(v('f13')?.value, 'Yes'); // answered before, remembered
  assert.equal(v('f15')?.value, null); // consent: their tick
  assert.equal(v('f15')?.source, 'consent');
  assert.equal(v('f11')?.source, 'file');

  const call = pageFillCall(plan, { base64: 'AA==', name: 'r.pdf', type: 'application/pdf' });
  assert.match(call, /^window\.__swipeApplyPageFill && window\.__swipeApplyPageFill\(/);
  assert.ok(call.includes('"key":"f11"') && call.includes('"key":"f2"'));
  assert.ok(!call.includes('"key":"f15"'), 'nothing is sent for consent boxes');
});

test('the page script never presses Submit or Apply, and leaves captchas alone', () => {
  assert.doesNotThrow(() => new Function(PAGE_SCAN_SCRIPT));
  assert.ok(!/\.submit\(|requestSubmit/.test(PAGE_SCAN_SCRIPT));
  assert.ok(!/apply for this|i'm interested/i.test(PAGE_SCAN_SCRIPT));
  assert.match(PAGE_SCAN_SCRIPT, /recaptcha\|captcha\|hcaptcha/);
});
