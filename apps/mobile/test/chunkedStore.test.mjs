// node --test apps/mobile/test/*.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkedStore } from '../src/lib/chunkedStore.ts';

const mem = () => {
  const m = new Map();
  return {
    m,
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => {
      assert.ok(Buffer.byteLength(v) <= 2048, 'fits the Keychain');
      assert.match(k, /^[\w.-]+$/, 'a key SecureStore accepts');
      m.set(k, v);
    },
    removeItem: async (k) => void m.delete(k),
  };
};
const KEY = 'sb-abc-auth-token';
const session = (n) => JSON.stringify({ access_token: 'x'.repeat(n), user: { name: 'आरव 🚀' } });

test('a long session comes back whole and leaves no old pieces', async () => {
  const secure = mem();
  const s = chunkedStore(secure, mem());
  for (const n of [9000, 100, 5000]) {
    await s.setItem(KEY, session(n));
    assert.deepEqual(JSON.parse(await s.getItem(KEY)), JSON.parse(session(n)));
  }
  assert.equal(secure.m.size, 1 + Math.ceil((5000 + 60) / 1800));
  await s.removeItem(KEY);
  assert.equal(secure.m.size, 0);
  assert.equal(await s.getItem(KEY), null);
});

test('a session saved by an earlier version is moved over, not lost', async () => {
  const secure = mem();
  const old = { m: new Map([[KEY, session(4000)]]), getItem: async (k) => old.m.get(k) ?? null, setItem: async () => {}, removeItem: async (k) => void old.m.delete(k) };
  const s = chunkedStore(secure, old);
  assert.deepEqual(JSON.parse(await s.getItem(KEY)), JSON.parse(session(4000)));
  assert.equal(old.m.size, 0, 'the plain copy is gone');
  assert.deepEqual(JSON.parse(await s.getItem(KEY)), JSON.parse(session(4000)));
});

test('if the secure store fails, the old copy stays; a half-written save keeps the last good one', async () => {
  const old = mem();
  old.m.set(KEY, session(50));
  const broken = { getItem: async () => null, setItem: async () => { throw new Error('locked'); }, removeItem: async () => {} };
  assert.equal(await chunkedStore(broken, old).getItem(KEY), session(50));
  assert.equal(old.m.size, 1);

  const secure = mem();
  const s = chunkedStore(secure, mem());
  await s.setItem(KEY, session(3000));
  const set = secure.setItem;
  let n = 0;
  secure.setItem = async (k, v) => { if (n++ === 1) throw new Error('killed'); return set(k, v); };
  await s.setItem(KEY, session(8000));
  secure.setItem = set;
  assert.deepEqual(JSON.parse(await s.getItem(KEY)), JSON.parse(session(3000)));
});
