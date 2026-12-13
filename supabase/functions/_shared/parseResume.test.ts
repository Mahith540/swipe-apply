// node --test supabase/functions/_shared/parseResume.test.ts
// Fixtures are made-up people, in the layouts PDF text extraction actually produces.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from './parseResume.ts';

const US_RESUME = `JORDAN A. RIVERA
Boston, MA | (617) 555-0142 | jordan.rivera@example.edu | linkedin.com/in/jordanrivera | github.com/jrivera
EDUCATION
Northeastern University Boston, MA
B.S. in Computer Science, Minor in Mathematics Expected May 2027
GPA: 3.82/4.0
Relevant Coursework: Algorithms, Operating Systems, Machine Learning
EXPERIENCE
Software Engineer Co-op June 2025 – December 2025
Wayfair Boston, MA
• Built a TypeScript service that cut checkout latency by 18% for 2M weekly users.
• Wrote integration tests in Jest and moved the service to Kubernetes.
Teaching Assistant, Khoury College of Computer Sciences Jan 2025 – May 2025
• Held weekly office hours for 120 students in Fundamentals of Computer Science.
PROJECTS
Campus Eats | GitHub
React Native, Firebase, Node.js
• Shipped a food-ordering app used by 900 students; 4.7 rating on the App Store.
• Designed the Firestore schema and wrote the payment webhook in Express.
TECHNICAL SKILLS
Languages: Java, Python, TypeScript, C++, SQL
Frameworks: React, React Native, Express, Spring Boot
Tools: Git, Docker, Kubernetes, AWS (EC2, S3), PostgreSQL`;

test('US layout: contact, name casing, links', () => {
  const r = parseResume(US_RESUME);
  assert.equal(r.name, 'Jordan A. Rivera');
  assert.equal(r.email, 'jordan.rivera@example.edu');
  assert.equal(r.phone, '(617) 555-0142');
  assert.deepEqual(
    r.links.map((l) => l.label),
    ['LinkedIn', 'GitHub'],
  );
  assert.deepEqual(r.warnings, []);
});

test('US layout: education with expected grad year and GPA', () => {
  const r = parseResume(US_RESUME);
  assert.equal(r.education.length, 1);
  assert.equal(r.education[0].school, 'Northeastern University');
  assert.match(r.education[0].degree ?? '', /^B\.S\. in Computer Science/);
  assert.equal(r.education[0].gpa, '3.82/4.0');
  assert.equal(r.gradYear, 2027);
  assert.equal(r.education[0].expected, true);
});

test('US layout: experience, title-first and one-line entries', () => {
  const r = parseResume(US_RESUME);
  assert.equal(r.experience.length, 2);
  assert.deepEqual(
    { company: r.experience[0].company, title: r.experience[0].title, dates: r.experience[0].dates },
    { company: 'Wayfair', title: 'Software Engineer Co-op', dates: 'June 2025 – December 2025' },
  );
  assert.equal(r.experience[0].bullets.length, 2);
  assert.equal(r.experience[1].title, 'Teaching Assistant');
  assert.equal(r.experience[1].company, 'Khoury College of Computer Sciences');
});

test('US layout: projects with stack lines, link labels dropped', () => {
  const r = parseResume(US_RESUME);
  assert.equal(r.projects.length, 1);
  assert.equal(r.projects[0].name, 'Campus Eats');
  assert.deepEqual(r.projects[0].stack, ['React Native', 'Firebase', 'Node.js']);
  assert.equal(r.projects[0].bullets.length, 2);
});

test('skills: grouped, canonicalised, parentheses dropped, no duplicates', () => {
  const r = parseResume(US_RESUME);
  assert.deepEqual(r.skillGroups.map((g) => g.label), ['Languages', 'Frameworks', 'Tools']);
  for (const s of ['Java', 'Python', 'TypeScript', 'C++', 'React Native', 'Spring Boot', 'AWS', 'PostgreSQL', 'Firebase', 'Jest', 'Machine Learning']) {
    assert.ok(r.skills.includes(s), `missing ${s}`);
  }
  assert.equal(new Set(r.skills.map((s) => s.toLowerCase())).size, r.skills.length);
  assert.ok(!r.skills.some((s) => s.includes('(')));
});

test('never invents: skills not on the resume are not added', () => {
  const r = parseResume(US_RESUME);
  for (const s of ['Rust', 'Go', 'Django', 'TensorFlow']) assert.ok(!r.skills.includes(s), `invented ${s}`);
});

test('India layout: name followed by city on the same line', () => {
  const r = parseResume(`Priya Sharma Bengaluru, India | +91 98450 12345
Email: priya.s@example.com GitHub: github.com/priyas
Education
Indian Institute of Technology Madras Chennai, India
Bachelor of Technology – Electrical Engineering; CGPA: 9.1/10 2022 – 2026
Skills
Python, MATLAB, Embedded C, PyTorch`);
  assert.equal(r.name, 'Priya Sharma');
  assert.equal(r.location, 'Bengaluru, India');
  assert.equal(r.phone, '+91 98450 12345');
  assert.equal(r.education[0].school, 'Indian Institute of Technology Madras');
  assert.equal(r.education[0].gpa, '9.1/10');
  assert.equal(r.gradYear, 2026);
  assert.ok(r.skills.includes('PyTorch'));
});

test('two-word city keeps the name intact', () => {
  const r = parseResume(`Sam Lee New York, NY | sam@example.com\nEducation\nColumbia University New York, NY\nB.A. Economics May 2028`);
  assert.equal(r.name, 'Sam Lee');
  assert.equal(r.location, 'New York, NY');
  assert.equal(r.education[0].school, 'Columbia University');
  assert.equal(r.gradYear, 2028);
});

test('scanned / empty PDF text gives a helpful warning instead of garbage', () => {
  const r = parseResume('  \n \n');
  assert.equal(r.name, null);
  assert.ok(r.warnings[0].includes('scanned image'));
  assert.deepEqual(r.skills, []);
});

test('India layout: B.Tech, CGPA, Class XII, batch year', () => {
  const r = parseResume(`Rohan Verma
+91-98765-43210 | rohan.verma@example.in | linkedin.com/in/rohanv
EDUCATION
Vellore Institute of Technology Vellore, Tamil Nadu
B.Tech in Computer Science and Engineering 2022 – 2026
CGPA: 8.74/10
Narayana Junior College Hyderabad
Class XII (Telangana State Board) – Percentage: 96.2% 2020 – 2022
SKILLS
Languages: C++, Java, Python, SQL
Core: DSA, OOPS, DBMS, Operating Systems`);
  assert.equal(r.name, 'Rohan Verma');
  assert.equal(r.phone, '+91-98765-43210');
  assert.equal(r.education.length, 2);
  assert.equal(r.education[0].school, 'Vellore Institute of Technology');
  assert.equal(r.education[0].degree, 'B.Tech in Computer Science and Engineering');
  assert.equal(r.education[0].gpa, '8.74/10');
  assert.equal(r.education[1].gpa, '96.2%');
  assert.equal(r.gradYear, 2026);
  assert.ok(r.skills.includes('Data Structures'));
});

test('"Batch of 2027" on its own line sets the grad year', () => {
  const r = parseResume(`Ananya Iyer
ananya@example.com
Education
Birla Institute of Technology and Science, Pilani
BE (Hons) Electronics and Instrumentation
Batch of 2027`);
  assert.equal(r.gradYear, 2027);
});
