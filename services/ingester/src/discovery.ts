// Helpers for scripts/discover.ts, kept here so they can be tested without running the lookup.

/** "Pine Labs | pinelabs" → { name, slugs: [pinelabs, pine-labs, …] }. */
export function slugsFor(line: string): { name: string; slugs: string[] } {
  const [rawName, extra] = line.split('|').map((x) => x.trim());
  const name = rawName;
  const base = name.toLowerCase().replace(/&/g, 'and').replace(/['’.]/g, '');
  const words = base.split(/[^a-z0-9]+/).filter(Boolean);
  const slugs = [
    ...(extra ? extra.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) : []),
    words.join(''),
    words.join('-'),
  ];
  return { name, slugs: [...new Set(slugs)].filter((s) => s.length >= 2) };
}
