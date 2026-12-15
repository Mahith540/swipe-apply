// node --test services/ingester/test/workday.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workdayCountryFacet, workdayPosted } from '../src/sources.ts';

test('finds India in a Workday site\'s location facets, however the site names them', () => {
  const nvidia = [
    { facetParameter: 'jobFamilyGroup', values: [{ descriptor: 'Engineering', id: 'e1', count: 900 }] },
    { facetParameter: 'locationHierarchy1', values: [{ descriptor: 'United States', id: 'us1', count: 800 }, { descriptor: 'India', id: 'in1', count: 120 }] },
  ];
  assert.deepEqual(workdayCountryFacet(nvidia, 'in'), { param: 'locationHierarchy1', id: 'in1' });
  // Nested group, custom parameter name (Salesforce).
  const salesforce = [{ facetParameter: 'locationMainGroup', values: [{ facetParameter: 'CF_-_Country_Extended', values: [{ descriptor: 'India ', id: 'in2', count: 92 }] }] }];
  assert.deepEqual(workdayCountryFacet(salesforce, 'in'), { param: 'CF_-_Country_Extended', id: 'in2' });
  assert.equal(workdayCountryFacet(nvidia.slice(0, 1), 'in'), null);
});

test('reads Workday\'s "Posted N Days Ago"', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  assert.equal(workdayPosted('Posted Today', now), '2026-12-14T00:00:00.000Z');
  assert.equal(workdayPosted('Posted 3 Days Ago', now), '2026-12-11T00:00:00.000Z');
  assert.equal(workdayPosted('Posted 30+ Days Ago', now), '2026-11-14T00:00:00.000Z');
  assert.equal(workdayPosted(undefined, now), null);
});
