// node --test supabase/functions/_shared/groq.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DraftError, groqDraft } from './groq.ts';

const reply = (status: number, content = '') =>
  new Response(status === 200 ? JSON.stringify({ choices: [{ message: { content } }] }) : 'nope', { status });

test('a busy or retired model hands over to the next one', async () => {
  const asked: string[] = [];
  const answers = [reply(429), reply(404), reply(200, '<think>plan</think>I built SpiderX because…')];
  const out = await groqDraft('k', 'sys', 'user', {
    models: ['a', 'b', 'c'],
    fetcher: async (_u, init) => {
      asked.push(JSON.parse(String(init.body)).model);
      return answers.shift()!;
    },
  });
  assert.deepEqual(asked, ['a', 'b', 'c']);
  assert.deepEqual(out, { text: 'I built SpiderX because…', model: 'c' });
});

test('all models busy says busy; a bad key stops at once', async () => {
  await assert.rejects(groqDraft('k', 's', 'u', { models: ['a', 'b'], fetcher: async () => reply(429) }), (e: DraftError) => e.status === 429);
  let calls = 0;
  await assert.rejects(groqDraft('k', 's', 'u', { models: ['a', 'b'], fetcher: async () => (calls++, reply(401)) }), (e: DraftError) => e.status === 401);
  assert.equal(calls, 1);
});

test('a model that hangs or is unreachable is skipped', async () => {
  let n = 0;
  const out = await groqDraft('k', 's', 'u', {
    models: ['slow', 'ok'],
    fetcher: async (_u, init) => {
      assert.ok(init.signal, 'every request has a time limit');
      if (n++ === 0) throw new DOMException('timed out', 'TimeoutError');
      return reply(200, 'Done');
    },
  });
  assert.equal(out.model, 'ok');
});
