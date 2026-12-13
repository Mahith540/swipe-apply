// node --test services/ingester/test/sources.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseKulaPage } from '../src/sources.ts';

// What a Kula careers page embeds: Next.js flight rows split across push() chunks, a jobs array whose
// descriptions point at text rows ("$1f"), and text rows sitting back to back with byte-length prefixes.
const desc1 = '<p>Build UPI rails. Java, Go and SQL. Freshers welcome — ₹ stipend.</p>';
const desc2 = '<p>Secure our APIs.</p>';
const bytes = (s: string) => Buffer.byteLength(s).toString(16);
const jobs = [
  { id: 5565, title: 'Software Development Engineer 1', listed: true, on_career_page: true, launch_at: '2026-06-10T06:46:30.000Z', end_at: null,
    ats_job: { job_description: '$1e', workplace: 'office', work_type_name: 'Full time', offices: [{ location: 'Bengaluru, Karnataka, India', remote: false }] } },
  { id: 4467, title: 'Security Engineer Intern', listed: true, on_career_page: true, launch_at: null, end_at: null,
    ats_job: { job_description: '$1f', workplace: 'remote', work_type_name: 'Internship', offices: [] } },
];
const flight = `0:["$","html",null,{}]\n1d:{"jobs":${JSON.stringify(jobs)}}\n1e:T${bytes(desc1)},${desc1}1f:T${bytes(desc2)},${desc2}`;
const cut = flight.indexOf('1f:T') + 2; // split mid-row, like real pages do
const page = [flight.slice(0, cut), flight.slice(cut)]
  .map((c) => `<script>self.__next_f.push([1,${JSON.stringify(c)}])</script>`)
  .join('');

test('Kula: jobs and their descriptions come out of the page data', () => {
  const { jobs: out, text } = parseKulaPage(page);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'Software Development Engineer 1');
  assert.equal(text(out[0].ats_job.job_description), desc1);
  assert.equal(text(out[1].ats_job.job_description), desc2);
});

test('Kula: a page without jobs gives an empty list', () => {
  assert.deepEqual(parseKulaPage('<html>No openings</html>').jobs, []);
});
