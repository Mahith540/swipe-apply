// Keeps the sign-in session in the phone's encrypted store (iOS Keychain / Android Keystore) instead of plain
// app storage. That store is meant for short values and a session is longer than it reliably takes, so it is
// written in pieces. No app imports here, so it can be tested on its own.

export interface Store {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Characters per piece; pieces are plain ASCII, so also bytes. iOS has refused values over about 2048. */
const PIECE = 1800;
const MAX_PIECES = 64;

/** Supabase stores JSON, where any character may be written as \uXXXX: one byte per character, safe to cut. */
const ascii = (s: string) => s.replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

/**
 * `key` holds "<set>:<pieces>"; the pieces are `key.<set>.<n>`. A new value goes into the other set and only then
 * is the head switched over, so being killed half-way leaves the old value readable. `old` is where earlier
 * versions of the app kept the session: it is moved over on first read, so nobody is signed out by the update.
 */
export function chunkedStore(secure: Store, old: Store): Store {
  const head = async (key: string) => {
    const m = (await secure.getItem(key))?.match(/^([01]):(\d{1,2})$/);
    return m ? { set: Number(m[1]), n: Math.min(Number(m[2]), MAX_PIECES) } : null;
  };
  const drop = async (key: string, h: { set: number; n: number }) => {
    for (let i = 0; i < h.n; i++) await secure.removeItem(`${key}.${h.set}.${i}`);
  };
  const read = async (key: string) => {
    const h = await head(key);
    if (!h) return null;
    const parts: string[] = [];
    for (let i = 0; i < h.n; i++) {
      const part = await secure.getItem(`${key}.${h.set}.${i}`);
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  };
  const write = async (key: string, value: string) => {
    const text = ascii(value);
    const n = Math.max(1, Math.ceil(text.length / PIECE));
    if (n > MAX_PIECES) throw new Error('Value too large for secure storage.');
    const before = await head(key);
    const set = before?.set === 0 ? 1 : 0;
    for (let i = 0; i < n; i++) await secure.setItem(`${key}.${set}.${i}`, text.slice(i * PIECE, (i + 1) * PIECE));
    await secure.setItem(key, `${set}:${n}`);
    if (before) await drop(key, before);
  };

  return {
    async getItem(key) {
      const value = await read(key).catch(() => null); // unreadable (restored phone, reset keystore): sign in again
      if (value != null) return value;
      const legacy = await old.getItem(key);
      if (legacy == null) return null;
      try {
        await write(key, legacy);
        if ((await read(key)) === ascii(legacy)) await old.removeItem(key);
      } catch {
        // couldn't move it: keep using the old copy for now and try again next time
      }
      return legacy;
    },
    async setItem(key, value) {
      try {
        await write(key, value);
        await old.removeItem(key);
      } catch (e) {
        console.warn('Could not save the session securely; you may have to sign in again.', (e as Error).message);
      }
    },
    async removeItem(key) {
      await old.removeItem(key);
      const h = await head(key).catch(() => null);
      await secure.removeItem(key);
      if (h) await drop(key, h);
    },
  };
}
