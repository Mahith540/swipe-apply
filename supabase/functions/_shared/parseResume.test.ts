// node --test supabase/functions/_shared/parseResume.test.ts
// Fixtures are made-up people, in the layouts PDF text extraction actually produces.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PARSER_VERSION, parseResume } from './parseResume.ts';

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

// An Indian student's layout: pipes in the contact line, "City, State" under a job, "Title, Company" headings,
// "Name | stack" project lines, and bullets that don't end in a full stop.
const IN_RESUME = `PRIYA SHARMA
priya.sharma@example.com | +91 98765 43210 | Hyderabad, Telangana | linkedin.com/in/priya-sharma-dev | github.com/priyasharma-dev

EDUCATION
Indian Institute of Information Technology, Hyderabad    2021 - 2025
B.Tech in Computer Science and Engineering, CGPA 8.7/10
Narayana Junior College, Hyderabad    2019 - 2021
Class XII (TSBIE), 96.4%

TECHNICAL SKILLS
Languages: Python, Java, C++, JavaScript, TypeScript, SQL
Frameworks: React, Node.js, Express, Django, Flask, TailwindCSS
Tools: Git, Docker, AWS, PostgreSQL, MongoDB, Redis, Linux

EXPERIENCE
Software Engineering Intern, Swiggy    May 2024 - Jul 2024
Bengaluru, Karnataka
• Built a Node.js and Redis caching layer for the restaurant menu service that cut p95 latency by 38% across 12 cities
• Wrote integration tests in Jest for 14 API endpoints, raising coverage from 52% to 81%
• Migrated three cron jobs from a legacy Python 2 codebase to Python 3 with Docker and AWS ECS

Research Intern, IIIT Hyderabad Data Lab    Dec 2023 - Apr 2024
• Fine-tuned transformer models in PyTorch for Telugu news classification, reaching 91% F1 on a 40k-article dataset

PROJECTS
CampusCart - Peer-to-peer marketplace | React, TypeScript, Node.js, Express, PostgreSQL, Docker, AWS EC2, Redis
• Built a marketplace used by 1,200+ students to buy and sell textbooks, with JWT auth and Razorpay test payments
• Designed a PostgreSQL schema with full-text search and deployed it on AWS EC2 behind Nginx
ExpenseSplit | Flutter, Firebase
• Bill-splitting app with UPI deep links, 500+ downloads on Play Store
`;

test('Indian layout: location from the contact line', () => {
  const r = parseResume(IN_RESUME);
  assert.equal(r.name, 'Priya Sharma');
  assert.equal(r.location, 'Hyderabad, Telangana');
});

test('Indian layout: school names are not cut at the city', () => {
  const r = parseResume(IN_RESUME);
  assert.deepEqual(r.education.map((e) => e.school), [
    'Indian Institute of Information Technology, Hyderabad',
    'Narayana Junior College, Hyderabad',
  ]);
  assert.equal(r.education[0].gpa, '8.7/10');
});

test('Indian layout: "Title, Company" with the city on the next line', () => {
  const [swiggy, lab] = parseResume(IN_RESUME).experience;
  assert.equal(swiggy.title, 'Software Engineering Intern');
  assert.equal(swiggy.company, 'Swiggy');
  assert.equal(swiggy.location, 'Bengaluru, Karnataka');
  assert.equal(swiggy.bullets.length, 3);
  assert.equal(lab.title, 'Research Intern');
  assert.equal(lab.company, 'IIIT Hyderabad Data Lab');
});

test('Indian layout: "Name | stack" projects, and a new title after an unpunctuated bullet', () => {
  const ps = parseResume(IN_RESUME).projects;
  assert.deepEqual(ps.map((p) => p.name), ['CampusCart - Peer-to-peer marketplace', 'ExpenseSplit']);
  assert.ok(ps[0].stack.includes('PostgreSQL'));
  assert.deepEqual(ps[1].stack, ['Flutter', 'Firebase']);
  assert.equal(ps[0].bullets.length, 2);
});

// The LaTeX-template layout many students use: company line then an italic title, "(6 months)" after the
// dates, a "| GitHub" label with an award after it, bracketed stack items, and a certifications section.
const LATEX_RESUME = `Kiran Reddy Bangalore, India | +91 90000 11111
LinkedIn: linkedin.com/in/kiran-reddy Email: kiran@example.com
GitHub: github.com/kiranr Portfolio: kiran.dev
Skills Summary
Languages: Python, Java, SQL
Cloud & DevOps: AWS (2× Certified), Docker, Git & GitHub
Education
RV College of Engineering Bangalore, India
Bachelor of Engineering – Computer Science; CGPA: 8.90/10 Expected May 2027
Relevant Courses: Operating Systems, Computer Networks
Experience
Acme Labs Jan 2025 – Jun 2025 (6 months)
Backend Intern
• Built a Kafka consumer in Java for order events.
Projects
TrackIt – Bus Tracker | GitHub Smart India Hackathon 2024 Winner
Python, FastAPI, Llama 3.1 (Groq), Docker
• Built live bus tracking for 40 routes.
Certifications & Achievements
• AWS Certified Cloud Practitioner (CLF-C02): Amazon Web Services, 2026.
• Smart India Hackathon 2024: Winner, software edition.`;

test('LaTeX layout: nothing on the resume is dropped', () => {
  const r = parseResume(LATEX_RESUME);
  assert.equal(r.version, PARSER_VERSION); // the app re-reads resumes parsed by an older version
  assert.ok(PARSER_VERSION >= 2);
  assert.equal(r.headings?.skills, 'Skills Summary');
  assert.deepEqual(r.sections, ['skills', 'education', 'experience', 'projects', 'certifications']);
  assert.equal(r.skillGroups[1].text, 'AWS (2× Certified), Docker, Git & GitHub');
  const [e] = r.education;
  assert.equal(e.school, 'RV College of Engineering');
  assert.equal(e.location, 'Bangalore, India');
  assert.deepEqual(e.details, ['Relevant Courses: Operating Systems, Computer Networks']);
  const [x] = r.experience;
  assert.deepEqual([x.company, x.title, x.dates, x.duration], ['Acme Labs', 'Backend Intern', 'Jan 2025 – Jun 2025', '(6 months)']);
  const [p] = r.projects;
  assert.equal(p.name, 'TrackIt – Bus Tracker');
  assert.equal(p.note, 'Smart India Hackathon 2024 Winner');
  assert.equal(p.stackText, 'Python, FastAPI, Llama 3.1 (Groq), Docker');
  assert.deepEqual(r.extras, [{
    section: 'certifications',
    title: 'Certifications & Achievements',
    items: ['AWS Certified Cloud Practitioner (CLF-C02): Amazon Web Services, 2026.', 'Smart India Hackathon 2024: Winner, software edition.'],
  }]);
});

// A PDF whose "•" marks were drawn as pictures (Word, some LaTeX): no bullet characters come out, and long points
// wrap onto a second line. Made-up person; the text is what unpdf gives for such a PDF.
const NO_MARKS = `Arjun Mehta
+91 98765 00000 | arjun.mehta@example.com | linkedin.com/in/arjunmehta | github.com/arjunm
EDUCATION
Vellore Institute of Technology Vellore, Tamil Nadu
Bachelor of Technology in Computer Science and Engineering; CGPA: 8.62/10 Aug 2022 – May 2026
EXPERIENCE
Software Development Intern May 2025 – Jul 2025
Zeta Suite Bengaluru, Karnataka
Designed and shipped a reconciliation microservice in Java and Spring Boot that processes over two million card
transactions every day across three issuing banks
Reduced the p99 latency of the ledger read API by 41% by adding a Redis cache and rewriting slow PostgreSQL
queries flagged by pg_stat_statements
Wrote contract tests with Pact for six internal services, catching four breaking changes before release
Machine Learning Research Intern Dec 2024 – Feb 2025
IIT Madras – Robert Bosch Centre for Data Science and AI Chennai, Tamil Nadu
Trained a lightweight transformer in PyTorch to detect fraudulent UPI transactions, improving recall by 12 points over
the gradient boosting baseline while keeping inference under 5 ms
PROJECTS
MediQueue | React, TypeScript, Node.js, Express, MongoDB, Socket.IO Jan 2025
Built a real-time hospital queue manager used by two clinics in Vellore, with live token updates over WebSockets and
SMS alerts through Twilio for patients waiting outside
Deployed on AWS EC2 with Docker and GitHub Actions; serves around 600 patients a week
StudySync | Flutter, Firebase, Python, FastAPI Aug 2024
Cross-platform study planner that turns a syllabus PDF into a revision timetable using spaced repetition
TECHNICAL SKILLS
Languages: Java, Python, TypeScript, JavaScript, C++, SQL
Frameworks: Spring Boot, React, Node.js, Express, FastAPI, Flutter, PyTorch
Developer Tools: Git, Docker, AWS (EC2, S3, Lambda), GitHub Actions, PostgreSQL, Redis, MongoDB
ACHIEVEMENTS
Finalist, Smart India Hackathon 2024 (top 5 of 300+ teams in the fintech track)
Solved 600+ problems on LeetCode; contest rating 1850 (top 7% globally)`;

test('points without "•" are kept, and wrapped lines join the point they belong to', () => {
  const r = parseResume(NO_MARKS);
  assert.deepEqual(r.experience.map((e) => [e.company, e.title, e.bullets.length]), [
    ['Zeta Suite', 'Software Development Intern', 3],
    ['IIT Madras – Robert Bosch Centre for Data Science and AI', 'Machine Learning Research Intern', 1],
  ]);
  assert.equal(
    r.experience[0].bullets[0],
    'Designed and shipped a reconciliation microservice in Java and Spring Boot that processes over two million card transactions every day across three issuing banks',
  );
  assert.ok(r.experience[0].bullets[1].endsWith('queries flagged by pg_stat_statements'));
});

test('projects without "•": one project per title, its points whole, its date kept', () => {
  const r = parseResume(NO_MARKS);
  assert.deepEqual(r.projects.map((p) => [p.name, p.dates, p.bullets.length]), [
    ['MediQueue', 'Jan 2025', 2],
    ['StudySync', 'Aug 2024', 1],
  ]);
  assert.equal(r.projects[0].stackText, 'React, TypeScript, Node.js, Express, MongoDB, Socket.IO');
  assert.ok(r.projects[0].bullets[0].endsWith('with live token updates over WebSockets and SMS alerts through Twilio for patients waiting outside'));
});

test('"•" points with wrapped lines and titles without a stack still read the same', () => {
  const marked = NO_MARKS
    .replace(/^(Designed|Reduced|Wrote|Trained|Built|Deployed|Cross-platform|Finalist|Solved)/gm, '• $1')
    .replace('MediQueue | React, TypeScript, Node.js, Express, MongoDB, Socket.IO Jan 2025', 'MediQueue Jan 2025')
    .replace('StudySync | Flutter, Firebase, Python, FastAPI Aug 2024', 'StudySync Aug 2024');
  const r = parseResume(marked);
  assert.deepEqual(r.experience.map((e) => e.bullets.length), [3, 1]);
  assert.deepEqual(r.projects.map((p) => [p.name, p.bullets.length]), [['MediQueue', 2], ['StudySync', 1]]);
  assert.equal(r.extras?.find((x) => x.section === 'certifications')?.items.length, 2);
});
