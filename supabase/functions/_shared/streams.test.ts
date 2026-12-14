// node --test supabase/functions/_shared/streams.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankJobs } from './rank.ts';
import { scoreJob } from './match.ts';
import { jobStreams, resumeStreams, streamFit, wantedStreams } from './streams.ts';

test('jobs get streams from their titles', () => {
  assert.deepEqual(jobStreams({ title: '[Backend, Onsite] Software Engineering Intern' }), ['backend']);
  assert.deepEqual(jobStreams({ title: 'Machine Learning Intern' }), ['ai_ml']);
  assert.deepEqual(jobStreams({ title: 'Talent Acquisition Intern - Noida' }), ['people']);
  assert.deepEqual(jobStreams({ title: 'QA Engineer- 1' }), ['qa']);
  assert.deepEqual(jobStreams({ title: 'Software Development Engineer Infra - 1' }), ['devops']);
  assert.deepEqual(jobStreams({ title: 'Full Stack Developer Intern' }).sort(), ['backend', 'frontend', 'fullstack']);
  assert.deepEqual(jobStreams({ title: 'SDE I' }), ['software']);
  assert.deepEqual(jobStreams({ title: 'Associate - Motor Insurance' }), []);
});

test('"match my resume" reads streams from skills', () => {
  const skills = ['Java', 'Spring Boot', 'FastAPI', 'PostgreSQL', 'React', 'Next.js', 'LangChain', 'RAG', 'AWS', 'Docker'];
  assert.deepEqual(resumeStreams(skills), ['backend', 'frontend', 'ai_ml', 'devops', 'fullstack']);
  assert.deepEqual(wantedStreams(['resume', 'qa'], skills).sort(), ['ai_ml', 'backend', 'devops', 'frontend', 'fullstack', 'qa']);
  assert.deepEqual(wantedStreams([], skills), []); // no pick: no preference
});

test('plain engineering titles fit any tech stream; non-tech picks leave them out', () => {
  assert.equal(streamFit({ title: 'Software Engineer, New Grad' }, ['backend']).kind, 'in');
  assert.equal(streamFit({ title: 'Software Engineer, New Grad' }, ['sales']).kind, 'out');
  assert.equal(streamFit({ title: 'Talent Acquisition Intern' }, ['backend']).kind, 'out');
  assert.equal(streamFit({ title: 'Associate - Motor Insurance' }, ['backend']).kind, 'any');
  assert.equal(streamFit({ title: 'Talent Acquisition Intern' }, []).kind, 'any');
});

test('the pile keeps only the student\'s streams, and the card says why', () => {
  const job = (id: string, title: string, company = id) =>
    ({ id, title, company_name: company, description: 'Java, Spring Boot, PostgreSQL', remote: false, grad_years: [], posted_at: null, location: 'Bengaluru' });
  const me = { skills: ['Java', 'Spring Boot', 'PostgreSQL'], gradYear: 2027, remoteOk: true, streams: ['backend'] };
  const pile = rankJobs([job('a', 'Talent Acquisition Intern', 'Paytm'), job('b', 'Backend Engineer Intern'), job('c', 'SDE I'), job('d', 'Associate - Operations Desk')], me);
  assert.deepEqual(pile.map((p) => p.job.id), ['b', 'c']);
  assert.ok(scoreJob(job('b', 'Backend Engineer Intern'), me).reasons.some((r) => r.text === 'Your stream: Backend'));
  // No streams picked: the deck is unchanged.
  assert.equal(rankJobs([job('a', 'Talent Acquisition Intern'), job('b', 'Backend Engineer Intern')], { ...me, streams: [] }).length, 2);
});
