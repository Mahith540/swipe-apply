// node --test services/ingester/test/closing.test.ts
// Which jobs a run may close, which links it may store, and how feed HTML becomes text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeBefore, httpsUrl, storable } from '../src/closing.ts';
import { htmlToText, type RawJob } from '../src/sources.ts';

const NOW = '2026-12-26T06:00:00.000Z';
const job = (p: Partial<RawJob>): RawJob => ({
  external_id: '1', title: 'SDE Intern', location: 'Pune, India', remote: false, description: '', apply_url: 'https://jobs.lever.co/a/1',
  posted_at: null, employment_type: null, salary_min: null, salary_max: null, salary_currency: null, ...p,
});

test('a full read closes what is missing now; a partial or empty one waits three days', () => {
  assert.equal(closeBefore(NOW, [job({})]), NOW);
  assert.equal(closeBefore(NOW, Object.assign([job({})], { partial: true })), '2026-12-23T06:00:00.000Z');
  assert.equal(closeBefore(NOW, []), '2026-12-23T06:00:00.000Z');
});

test('only https web links are kept, unchanged', () => {
  const keep = 'https://himalayas.app/companies/x/jobs/y?utm_source=a&b=%20c';
  assert.equal(httpsUrl(keep), keep);
  assert.equal(httpsUrl('http://jobs.lever.co/a/1'), 'https://jobs.lever.co/a/1');
  for (const bad of ['javascript:alert(1)', 'intent://x#Intent;end', 'tel:123', 'https://user:pw@evil.example/', 'not a url', '', null, undefined])
    assert.equal(httpsUrl(bad), null, String(bad));
});

test('repeats and unusable jobs are dropped before the database sees them', () => {
  const kept = storable([job({}), job({ title: 'SDE Intern (updated)' }), job({ external_id: '2', apply_url: 'javascript:1' }), job({ external_id: '3', title: '' })]);
  assert.deepEqual(kept.map((j) => j.title), ['SDE Intern (updated)']);
});

test('feed HTML becomes readable text: entities, lists, no scripts, and "<" in prose survives', () => {
  assert.equal(htmlToText('&lt;p&gt;You&amp;rsquo;ll build R&amp;amp;D tools&lt;/p&gt;'), 'You’ll build R&D tools');
  assert.equal(htmlToText('<ul><li>Java &#8211; 0&#x2013;1 yrs</li><li>SQL</li></ul>'), '• Java – 0–1 yrs\n• SQL');
  assert.equal(htmlToText('<p>Hi</p><script>steal()</script><style>p{}</style>'), 'Hi');
  assert.equal(htmlToText('experience &amp;lt; 2 years'), 'experience < 2 years');
});
