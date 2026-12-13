// Tiny pub/sub so a swipe on the deck can make the tab bar react
// (the card "lands" in Ledger or Pinned and that tab bumps).

export type BusEvent = 'ledger' | 'pinned';
type Fn = (e: BusEvent) => void;
const subs = new Set<Fn>();

export const bus = {
  emit: (e: BusEvent) => subs.forEach((f) => f(e)),
  on: (f: Fn) => {
    subs.add(f);
    return () => void subs.delete(f);
  },
};
