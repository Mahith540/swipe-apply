// node --test supabase/functions/_shared/fillGuard.test.ts
// The student's resume and answers go only into pages we expect, whatever a page claims.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayFill, onlyAt, pageHost, readPageMessage } from './fillGuard.ts';

test('the host is read from the real address, not from tricks in it', () => {
  assert.equal(pageHost('https://Jobs.Lever.co/acme/1?x=y'), 'jobs.lever.co');
  assert.equal(pageHost('https://jobs.lever.co:443/a'), 'jobs.lever.co');
  for (const bad of ['http://jobs.lever.co/', 'https://jobs.lever.co@evil.example/', 'javascript:1', 'about:blank', 'data:text/html,x', 'https:///x', '', null, undefined])
    assert.equal(pageHost(bad), null, String(bad));
  assert.equal(pageHost('https://evil.example\\@jobs.lever.co/'), 'evil.example');
});

test('form hosts and the job\'s own site are filled; look-alikes and anything else are not', () => {
  const job = { apply_url: 'https://www.acme.com/careers/1' };
  for (const ok of ['https://job-boards.greenhouse.io/a/jobs/1', 'https://job-boards.eu.greenhouse.io/x', 'https://careers.kula.ai/a/1', 'https://acme.com/x', 'https://careers.acme.com/apply'])
    assert.ok(mayFill(ok, job), ok);
  for (const no of ['https://greenhouse.io.evil.example/', 'https://notgreenhouse.io/', 'https://evil.example/?u=https://jobs.lever.co', 'https://acme.com.evil.example/', 'http://acme.com/', 'https://notacme.com/'])
    assert.ok(!mayFill(no, job), no);
});

test('a job site\'s own pages are not the application form', () => {
  const job = { apply_url: 'https://himalayas.app/companies/x/jobs/y', listed: true };
  assert.ok(!mayFill('https://himalayas.app/signup', job));
  assert.ok(mayFill('https://jobs.ashbyhq.com/x/1/application', job));
});

test('a script is tied to the host it was written for', () => {
  const run = (hostname: string) => {
    const window = { location: { hostname }, got: 0 };
    new Function('window', onlyAt('jobs.lever.co', 'window.got = 1;'))(window);
    return window.got;
  };
  assert.equal(run('jobs.lever.co'), 1);
  assert.equal(run('evil.example'), 0);
});

test('messages from a page are checked and trimmed', () => {
  assert.equal(readPageMessage('nope'), null);
  assert.equal(readPageMessage('null'), null);
  assert.equal(readPageMessage('{"type":"other"}'), null);
  assert.equal(readPageMessage(JSON.stringify({ type: 'questions', fields: 'x' })), null);
  assert.equal(readPageMessage('x'.repeat(300_001)), null);
  const m = readPageMessage(JSON.stringify({ type: 'questions', fields: [{ key: 'f1', kind: 'text', label: 'Email', required: true }, { key: '"]);steal(["', kind: 'text' }, { key: 'f2', kind: 'magic' }, null] }));
  assert.ok(m?.type === 'questions');
  assert.deepEqual(m.fields.map((f) => [f.key, f.label, f.required]), [['f1', 'Email', true]]);
  const e = readPageMessage(JSON.stringify({ type: 'error', message: 'a'.repeat(5000) }));
  assert.ok(e?.type === 'error' && e.message.length === 200);
});
