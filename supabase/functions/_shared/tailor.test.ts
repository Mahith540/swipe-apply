// node --test supabase/functions/_shared/tailor.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from './parseResume.ts';
import { resumeLines, tailorResume } from './tailor.ts';

const RESUME = parseResume(`Rohan Verma
+91-98765-43210 | rohan.verma@example.in | github.com/rohanv
EDUCATION
Vellore Institute of Technology Vellore, Tamil Nadu
B.Tech in Computer Science and Engineering 2022 – 2026
CGPA: 8.74/10
EXPERIENCE
Software Engineering Intern May 2025 – July 2025
Razorpay Bengaluru, India
• Wrote onboarding docs for new merchants.
• Built a Java service on Kafka that cut settlement lag by 30%.
• Added PostgreSQL indexes for the payouts dashboard.
PROJECTS
Campus Eats | GitHub
React, Firebase
• Shipped a food-ordering app used by 900 students.
LedgerLite
Java, Spring Boot, PostgreSQL
• Double-entry ledger with idempotent REST APIs in Java.
SKILLS
Frontend: React, JavaScript, HTML
Backend: Java, Spring Boot, PostgreSQL, Kafka
Tools: Git, Docker`);

const BACKEND = {
  title: 'SDE Intern, Payments Backend',
  company_name: 'Cashfree',
  description: 'You will build services in Java on Kafka and PostgreSQL.\n• Strong REST APIs fundamentals\nNice to have: Docker, Kubernetes',
};

test('matched skills lead, in the job’s order; missing ones are reported, not added', () => {
  const t = tailorResume(RESUME, BACKEND);
  assert.deepEqual(t.matched.slice(0, 3), ['Java', 'Kafka', 'PostgreSQL']);
  assert.ok(t.missing.includes('Kubernetes'));
  assert.ok(!t.resume.skills.includes('Kubernetes'));
  assert.deepEqual(t.resume.skills.slice(0, 3), ['Java', 'Kafka', 'PostgreSQL']);
  assert.equal(t.resume.skillGroups[0].label, 'Backend');
  assert.equal(t.resume.skillGroups[0].items[0], 'Java');
});

test('relevant bullets and projects move up; job order stays chronological', () => {
  const t = tailorResume(RESUME, BACKEND);
  assert.match(t.resume.experience[0].bullets[0], /Java service on Kafka/);
  assert.match(t.resume.experience[0].bullets.at(-1)!, /onboarding docs/);
  assert.equal(t.resume.projects[0].name, 'LedgerLite');
  const front = tailorResume(RESUME, { title: 'Frontend Intern', description: 'React and JavaScript.' });
  assert.equal(front.resume.projects[0].name, 'Campus Eats');
  assert.deepEqual(front.resume.experience.map((e) => e.company), RESUME.experience.map((e) => e.company));
});

test('never invents, rewords or drops a line', () => {
  for (const job of [BACKEND, { title: 'Data Analyst Intern', description: 'SQL, Python, Tableau, Excel.' }]) {
    const t = tailorResume(RESUME, job);
    assert.deepEqual([...resumeLines(t.resume)].sort(), [...resumeLines(RESUME)].sort());
  }
});

test('evidence says where each matched skill shows up', () => {
  const t = tailorResume(RESUME, BACKEND);
  const kafka = t.evidence.find((e) => e.skill === 'Kafka')!;
  assert.ok(kafka.where.includes('Razorpay'));
  const pg = t.evidence.find((e) => e.skill === 'PostgreSQL')!;
  assert.ok(pg.where.includes('LedgerLite'));
});
