// node --test supabase/functions/_shared/resumeHtml.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from './parseResume.ts';
import { resumeHtml } from './resumeHtml.ts';

const r = parseResume(`ASHA RAO
asha@example.com | +91 90000 00000 | Pune, Maharashtra | github.com/asha-rao

EDUCATION
College of Engineering Pune 2022 - 2026
B.Tech in Computer Engineering, CGPA 9.1/10

PROJECTS
TrainTrack | React, Node.js
• Live train delay tracker
`);

test('page margins: set by the page for a browser, left to the PDF maker on iOS', () => {
  assert.match(resumeHtml(r, []), /@page \{ size: A4; margin: 40pt 42pt 40pt 42pt; \}/);
  assert.match(resumeHtml(r, [], { printerMargins: true }), /@page \{ size: A4; margin: 0; \}/);
});

test('always a white page, whatever the phone\'s dark mode', () => {
  const html = resumeHtml(r, []);
  assert.match(html, /color-scheme: light/);
  assert.match(html, /background: #fff/);
});

test('contact items stay whole; links shown without https://', () => {
  const html = resumeHtml(r, []);
  assert.match(html, /<span>github\.com\/asha-rao<\/span>/);
  assert.match(html, /<span>Pune, Maharashtra<\/span>/);
});

test('project stack sits after the name and asked-for skills are bold', () => {
  assert.match(resumeHtml(r, ['React']), /<b>TrainTrack<\/b> <span class="soft">\| <b>React<\/b>, Node\.js<\/span>/);
});

test('text is escaped', () => {
  assert.match(resumeHtml({ ...r, name: 'A <b>&' }, []), /<h1>A &lt;b&gt;&amp;<\/h1>/);
});
