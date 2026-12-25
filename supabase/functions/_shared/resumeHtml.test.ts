// node --test supabase/functions/_shared/resumeHtml.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from './parseResume.ts';
import { headingCase, resumeHtml } from './resumeHtml.ts';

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
  assert.match(resumeHtml(r, []), /@page \{ size: A4; margin: 30pt 36pt 30pt 36pt; \}/);
  assert.match(resumeHtml(r, [], { printerMargins: true }), /@page \{ size: A4; margin: 0; \}/);
});

test('always a white page, whatever the phone\'s dark mode', () => {
  const html = resumeHtml(r, []);
  assert.match(html, /color-scheme: light/);
  assert.match(html, /background: #fff/);
});

test('contact: links without https://, location and phone together', () => {
  const html = resumeHtml(r, []);
  assert.match(html, /GitHub: <u>github\.com\/asha-rao<\/u>/);
  assert.match(html, /Pune, Maharashtra \| \+91 90000 00000/);
});

test('project: name, then its stack, with asked-for skills bold (not inside longer words)', () => {
  const html = resumeHtml(r, ['React', 'Java']);
  assert.match(html, /<span class="org">TrainTrack<\/span>/);
  assert.match(html, /<i><b>React<\/b>, Node\.js<\/i>/);
  assert.doesNotMatch(resumeHtml({ ...r, skills: ['JavaScript'], skillGroups: [] }, ['Java']), /<b>Java<\/b>Script/);
});

test('sections follow the student\'s order and headings; extra sections are kept', () => {
  const html = resumeHtml({
    ...r,
    sections: ['projects', 'education', 'certifications'],
    headings: { projects: 'Things I Built', education: 'Education' },
    extras: [{ section: 'certifications', title: 'Awards', items: ['Hackathon: Winner, 2025'] }],
  }, []);
  const at = (s: string) => html.indexOf(`<h2>${s}</h2>`);
  assert.ok(at('Things I Built') >= 0 && at('Things I Built') < at('Education') && at('Education') < at('Awards'));
  assert.match(html, /<span class="lab">Hackathon:<\/span> Winner, 2025/);
});

test('text is escaped', () => {
  assert.match(resumeHtml({ ...r, name: 'A <b>&' }, []), /<h1>A &lt;b&gt;&amp;<\/h1>/);
});

test('the page shrinks its type to fit one A4 page (the iPhone clips a second page)', () => {
  const html = resumeHtml({ ...r }, [], { printerMargins: true });
  assert.match(html, /body \{[^}]*width: 523pt;/);
  assert.match(html, /font-size: calc\(9\.4pt \* var\(--f\)\)/);
  assert.match(html, /<script>\(function\(\)\{[^<]*setProperty\('--f'/);
});

test('headings print in one style, however the resume wrote them', () => {
  assert.equal(headingCase('TECHNICAL SKILLS'), 'Technical Skills');
  assert.equal(headingCase('CERTIFICATIONS & ACHIEVEMENTS'), 'Certifications & Achievements');
  assert.equal(headingCase('Projects:'), 'Projects');
  assert.equal(headingCase('Work experience'), 'Work Experience');
  assert.equal(headingCase('Positions of Responsibility'), 'Positions of Responsibility');
  assert.equal(headingCase('AI and ML Projects'), 'AI and ML Projects');
});

test('a project\'s date prints on its title line', () => {
  const html = resumeHtml({ ...r, projects: [{ name: 'MediQueue', stack: [], dates: 'Jan 2025', bullets: ['Built it.'] }] }, []);
  assert.match(html, /MediQueue<\/span><\/div><div class="r">Jan 2025<\/div>/);
});
