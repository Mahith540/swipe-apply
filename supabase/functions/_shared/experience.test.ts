// node --test supabase/functions/_shared/experience.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { experienceLabel, requiredYears } from './experience.ts';

test('the card shows the experience a posting asks for', () => {
  assert.equal(experienceLabel('• 0-1 years of experience in software engineering'), '0–1 yrs');
  assert.equal(experienceLabel('Freshers or candidates with up to 1 year of work experience'), '0–1 yrs');
  assert.equal(experienceLabel('Experience: 0 months – 5 years | Freshers welcome'), '0–5 yrs');
  assert.equal(experienceLabel('Experience\n• 3-7 Years\n'), '3–7 yrs');
  assert.equal(experienceLabel('work experience of 1+ years'), '1+ yrs');
  assert.equal(experienceLabel('Open to freshers from the 2027 batch'), 'Freshers');
  assert.equal(experienceLabel('Founded 25 years ago, we build payments.'), 'None listed');
  assert.equal(experienceLabel(null), 'None listed');
});

test('requiredYears is the fewest years asked for', () => {
  assert.equal(requiredYears('• 1–3 years in product analytics'), 1);
  assert.equal(requiredYears('CA Fresher, Minimum 3-5 Years’ experience'), 3);
  assert.equal(requiredYears('nothing about it'), null);
});
