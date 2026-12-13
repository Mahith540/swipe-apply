// node --test supabase/functions/_shared/match.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobCountries, scoreJob, type Seeker } from './match.ts';
import { findSkills } from './skills.ts';

const me: Seeker = {
  skills: ['Python', 'TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'AWS', 'Git'],
  gradYear: 2027,
  remoteOk: true,
  degrees: ['B.S. in Computer Science'],
};

const frontend = {
  title: 'Software Engineering Intern, Frontend',
  remote: false,
  grad_years: [2027],
  description: `About the role
You will build product features in React and TypeScript.
• Experience with Node.js and PostgreSQL
• Comfortable with Git and code review
Nice to have: GraphQL, Docker`,
};

test('prose scanning ignores everyday words', () => {
  assert.deepEqual(findSkills('Join the rest of the team, react quickly, and go further in Spring 2027.'), []);
  assert.deepEqual(findSkills('We use React, REST APIs, Next.js and Go (golang).'), ['React', 'REST APIs', 'Next.js', 'Go']);
});

test('strong fit: required skills covered, class year matches', () => {
  const f = scoreJob(frontend, me);
  assert.ok(f.score! >= 85, `score ${f.score}`);
  assert.deepEqual(f.missing, []);
  assert.deepEqual(f.bonus, ['Docker']);
  assert.equal(f.reasons[0].text, 'You have React, TypeScript, Node.js +2');
  assert.equal(f.reasons[1].text, 'Hiring the class of 2027');
});

test('nice-to-have skills never show up as missing', () => {
  const f = scoreJob(frontend, { ...me, skills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'Git'] });
  assert.ok(!f.missing.includes('GraphQL'));
  assert.ok(!f.missing.includes('Docker'));
});

test('missing required skills lower the score and are named', () => {
  const f = scoreJob(
    { title: 'Backend Engineer, New Grad', remote: true, grad_years: [], description: 'We build in Go and Kubernetes with Kafka and Terraform. You will write Python services.' },
    me,
  );
  assert.deepEqual(f.matched, ['Python']);
  assert.deepEqual(f.missing, ['Kubernetes', 'Kafka', 'Terraform']);
  assert.ok(f.score! < 55, `score ${f.score}`);
  assert.ok(f.reasons.some((r) => !r.ok && r.text === 'Not on your resume: Kubernetes, Kafka +1'));
  assert.ok(f.reasons.some((r) => r.ok && r.text === 'Remote friendly'));
});

test('PhD-only roles are flagged for non-PhD students', () => {
  const f = scoreJob({ title: 'Research Scientist Intern (PhD)', remote: false, grad_years: [], description: 'Python, PyTorch' }, me);
  assert.ok(f.reasons.some((r) => r.text === 'Asks for a PhD'));
  assert.ok(f.score! < 50, `score ${f.score}`);
  const g = scoreJob({ title: 'ML Intern', remote: false, grad_years: [], description: 'Pursuing a BS/MS or PhD in CS. Python.' }, me);
  assert.ok(!g.reasons.some((r) => r.text === 'Asks for a PhD'));
});

test('wrong class year is called out', () => {
  const f = scoreJob({ ...frontend, grad_years: [2026] }, me);
  assert.ok(f.reasons.some((r) => !r.ok && r.text === 'Wants class of 2026'));
  assert.ok(f.score! < scoreJob(frontend, me).score!);
});

test('no resume yet → no score, no reasons', () => {
  const f = scoreJob(frontend, { skills: [], gradYear: null, remoteOk: true });
  assert.equal(f.score, null);
  assert.deepEqual(f.reasons, []);
});

test('posting with no listed stack is neutral, not punished', () => {
  const f = scoreJob({ title: 'Product Analyst Intern', remote: false, grad_years: [], description: 'Work with stakeholders to understand customer needs.' }, me);
  assert.ok(f.score! >= 60 && f.score! <= 70, `score ${f.score}`);
});

test('one or two listed skills cannot produce a near-perfect score', () => {
  const thin = scoreJob({ title: 'Software Engineer Intern', remote: false, grad_years: [], description: 'You know Python.' }, me);
  const full = scoreJob(frontend, me);
  assert.ok(thin.score! < 80, `thin ${thin.score}`);
  assert.ok(full.score! > thin.score!);
  const oneMissing = scoreJob({ title: 'Software Engineer, New Grad', remote: false, grad_years: [], description: 'Experience with Spark.' }, me);
  assert.ok(oneMissing.score! >= 45, `one missing ${oneMissing.score}`);
});

test('engineers see non-engineering tracks flagged, but analysts and data roles are not', () => {
  const design = scoreJob({ title: 'Product Design Intern', remote: false, grad_years: [], description: 'Figma prototypes.' }, me);
  assert.ok(design.reasons.some((r) => r.text === 'A design role, not engineering'));
  const data = scoreJob({ title: 'Data Analyst, Intern', remote: false, grad_years: [], description: 'SQL and Python.' }, me);
  assert.ok(!data.reasons.some((r) => r.text.includes('not engineering')));
  const designer = scoreJob({ title: 'Product Design Intern', remote: false, grad_years: [], description: 'Figma prototypes.' }, { skills: ['Figma'], gradYear: null, remoteOk: true });
  assert.ok(!designer.reasons.some((r) => r.text.includes('not engineering')));
});

test('location: your cities count, other cities are flagged, remote is fine when allowed', () => {
  const nyc = { ...frontend, location: 'New York, NY (HQ)' };
  const inCity = scoreJob(nyc, { ...me, locations: ['New York', 'Boston'] });
  assert.ok(inCity.reasons.some((r) => r.ok && r.text === 'In New York'));
  const elsewhere = scoreJob({ ...frontend, location: 'Austin, TX' }, { ...me, locations: ['New York', 'Boston'] });
  assert.ok(elsewhere.reasons.some((r) => !r.ok && r.text === 'Outside your cities'));
  assert.ok(elsewhere.score! < inCity.score!);
  const bay = scoreJob({ ...frontend, location: 'South San Francisco HQ' }, { ...me, locations: ['SF Bay Area'] });
  assert.ok(bay.reasons.some((r) => r.text === 'In SF Bay Area'));
  const remote = scoreJob({ ...frontend, location: 'Remote, United States', remote: true }, { ...me, locations: ['Boston'] });
  assert.ok(!remote.reasons.some((r) => r.text === 'Outside your cities'));
  const anywhere = scoreJob({ ...frontend, location: 'Austin, TX' }, { ...me, locations: [] });
  assert.ok(!anywhere.reasons.some((r) => r.text === 'Outside your cities'));
});

test('sponsorship: "won\'t sponsor" is flagged only for students who need it', () => {
  const job = { ...frontend, description: frontend.description + '\nWe are unable to sponsor or take over sponsorship of an employment visa at this time.' };
  const needs = scoreJob(job, { ...me, needsSponsorship: true });
  assert.ok(needs.reasons.some((r) => !r.ok && r.text === 'Says it won’t sponsor visas'));
  assert.ok(needs.score! < 65, `score ${needs.score}`);
  const citizen = scoreJob(job, { ...me, needsSponsorship: false });
  assert.ok(!citizen.reasons.some((r) => r.text.includes('sponsor')));
  for (const phrase of [
    'Applicants must be authorized to work in the US without the need for current or future visa sponsorship.',
    'This role does not offer visa sponsorship.',
    'No sponsorship available for this position.',
  ]) {
    const f = scoreJob({ ...frontend, description: phrase }, { ...me, needsSponsorship: true });
    assert.ok(f.reasons.some((r) => r.text === 'Says it won’t sponsor visas'), phrase);
  }
  const yes = scoreJob({ ...frontend, description: 'Visa sponsorship is available for this role.' }, { ...me, needsSponsorship: true });
  assert.ok(yes.reasons.some((r) => r.ok && r.text === 'Mentions visa sponsorship'));
});

test("the employer's own name is not a skill requirement", () => {
  const f = scoreJob(
    { title: 'Product Design Intern', company_name: 'Figma', remote: false, grad_years: [], description: 'Help millions use Figma. Prototype in React.' },
    me,
  );
  assert.ok(!f.missing.includes('Figma'));
  assert.deepEqual(f.matched, ['React']);
});

test('India: cities and their old names match job locations', () => {
  const blr = scoreJob({ ...frontend, location: 'Bangalore, Karnataka' }, { ...me, locations: ['Bengaluru'] });
  assert.ok(blr.reasons.some((r) => r.ok && r.text === 'In Bengaluru'));
  const ggn = scoreJob({ ...frontend, location: 'Gurgaon, Haryana' }, { ...me, locations: ['Delhi NCR'] });
  assert.ok(ggn.reasons.some((r) => r.ok && r.text === 'In Delhi NCR'));
  const bom = scoreJob({ ...frontend, location: 'Powai, Mumbai' }, { ...me, locations: ['Pune'] });
  assert.ok(bom.reasons.some((r) => r.text === 'Outside your cities'));
});

test('jobCountries reads countries from messy locations', () => {
  const cases: [string, string[]][] = [
    ['Bengaluru, India', ['IN']],
    ['Onsite in Bangalore', ['IN']],
    ['Chennai, TN, India', ['IN']],
    ['Indianapolis, IN', ['US']],
    ['Remote, United States', ['US']],
    ['San Francisco, CA, US; Remote, US', ['US']],
    ['Hyderabad, Telangana; Seattle, WA', ['IN', 'US']],
    ['London, UK', ['GB']],
    ['Seoul, South Korea', ['KR']],
    ['In-Office', []],
  ];
  for (const [l, want] of cases) assert.deepEqual(jobCountries(l), want, l);
});

test('work countries: jobs abroad need a visa, home jobs do not', () => {
  const indian: Seeker = { ...me, workCountries: ['IN'], openAbroad: true };
  const home = scoreJob({ ...frontend, location: 'Bengaluru, India' }, indian);
  const us = scoreJob({ ...frontend, location: 'New York, NY' }, indian);
  assert.ok(!home.reasons.some((r) => r.text.includes('visa')));
  assert.ok(us.reasons.some((r) => !r.ok && r.text === 'In the US: needs a work visa'));
  assert.ok(us.score! < home.score!);
  // A posting that says it won't sponsor is a dead end for someone abroad.
  const noVisa = scoreJob({ ...frontend, location: 'New York, NY', description: frontend.description + '\nThis role does not offer visa sponsorship.' }, indian);
  assert.ok(noVisa.reasons.some((r) => r.text === 'In the US, and won’t sponsor visas'));
  assert.ok(noVisa.score! < us.score!);
  const sponsors = scoreJob({ ...frontend, location: 'London, UK', description: frontend.description + '\nVisa sponsorship is available.' }, indian);
  assert.ok(sponsors.reasons.some((r) => r.ok && r.text === 'In the UK, sponsors visas'));
  // Not open to moving abroad: strongly down-ranked, whatever the posting says.
  const stayHome = scoreJob({ ...frontend, location: 'New York, NY' }, { ...indian, openAbroad: false });
  assert.ok(stayHome.reasons.some((r) => r.text === 'In the US: you’d need a work visa'));
  assert.ok(stayHome.score! < 50, `score ${stayHome.score}`);
  // Can work in both: no visa talk anywhere.
  const both = scoreJob({ ...frontend, location: 'New York, NY' }, { ...me, workCountries: ['IN', 'US'] });
  assert.ok(!both.reasons.some((r) => r.text.includes('visa')));
  // Unknown location: no guess.
  const unknown = scoreJob({ ...frontend, location: 'In-Office' }, indian);
  assert.ok(!unknown.reasons.some((r) => r.text.includes('visa')));
});
