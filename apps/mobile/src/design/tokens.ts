// "Riso Press" design system.
// Jobs are printed posters: fluorescent riso inks on warm paper, editorial type,
// ticket-stub details in mono. Applying is stamping a ticket and posting it.

import { useColorScheme } from 'react-native';

export const font = {
  display: 'BricolageGrotesque_800ExtraBold',
  displaySemi: 'BricolageGrotesque_600SemiBold',
  body: 'BricolageGrotesque_400Regular',
  bodyMedium: 'BricolageGrotesque_500Medium',
  serif: 'InstrumentSerif_400Regular',
  serifItalic: 'InstrumentSerif_400Regular_Italic',
  mono: 'SpaceMono_400Regular',
  monoBold: 'SpaceMono_700Bold',
} as const;

/** Riso drum colours. `on` is the ink that reads on top of it. */
export const ink = {
  pink: { bg: '#FF4FA3', on: '#1A0F14', partner: '#2F5DFF' },
  yellow: { bg: '#FFD23F', on: '#191508', partner: '#FF4FA3' },
  blue: { bg: '#2F5DFF', on: '#F7F3EA', partner: '#FFD23F' },
  green: { bg: '#00B86B', on: '#0C1A12', partner: '#FFD23F' },
  orange: { bg: '#FF6A2B', on: '#1C0D05', partner: '#2F5DFF' },
  lilac: { bg: '#B69CFF', on: '#140F24', partner: '#FF6A2B' },
  mint: { bg: '#7FE0C8', on: '#0B1915', partner: '#FF4FA3' },
} as const;
export type InkName = keyof typeof ink;
export const INK_ORDER: InkName[] = ['pink', 'yellow', 'blue', 'green', 'orange', 'lilac', 'mint'];

export interface Paper {
  paper: string;
  paperDeep: string;
  ink: string;
  inkSoft: string;
  rule: string;
  yes: string;
  no: string;
  later: string;
  accent: string;
  dark: boolean;
}

const lightPaper: Paper = {
  paper: '#F2EEE3',
  paperDeep: '#E7E1D2',
  ink: '#141210',
  inkSoft: '#6A6358',
  rule: 'rgba(20,18,16,0.14)',
  yes: ink.green.bg,
  no: ink.pink.bg,
  later: ink.yellow.bg,
  accent: ink.blue.bg,
  dark: false,
};

const darkPaper: Paper = {
  paper: '#14130F',
  paperDeep: '#1F1D18',
  ink: '#F2EEE3',
  inkSoft: '#9C9587',
  rule: 'rgba(242,238,227,0.14)',
  yes: ink.green.bg,
  no: ink.pink.bg,
  later: ink.yellow.bg,
  accent: '#7D97FF',
  dark: true,
};

export const usePaper = (): Paper => (useColorScheme() === 'dark' ? darkPaper : lightPaper);

/** Stable, cheap string hash so each company always prints in the same inks. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function inkFor(name: string) {
  const key = INK_ORDER[hash(name) % INK_ORDER.length];
  return { key, ...ink[key] };
}

export type Motif = 'sun' | 'stripes' | 'dots' | 'arches' | 'blocks';
const MOTIFS: Motif[] = ['sun', 'stripes', 'dots', 'arches', 'blocks'];
export const motifFor = (name: string): Motif => MOTIFS[(hash(name) >>> 5) % MOTIFS.length];

/** Ticket number printed on each poster, stable per job. */
export const ticketNo = (id: string) => String(hash(id) % 10000).padStart(4, '0');

export function ago(iso: string | null): string | null {
  if (!iso) return null;
  const d = (Date.now() - new Date(iso).getTime()) / 86400000;
  if (d < 1) return 'today';
  if (d < 2) return '1d ago';
  if (d < 30) return `${Math.floor(d)}d ago`;
  return `${Math.floor(d / 30)}mo ago`;
}

/**
 * Pay as people say it. INR: yearly CTC in lakhs ("₹8–12 LPA"), stipends per month ("₹40k/mo").
 * Elsewhere: "$45/hr", "120k–150k USD". The currency may carry the period: "INR/mo", "USD/hr".
 */
export function pay(min: number | null, max: number | null, cur: string | null) {
  if (min == null && max == null) return null;
  const [code, per] = (cur ?? '').split('/');
  const span = (f: (n: number) => string) =>
    min != null && max != null && min !== max ? `${f(min)}–${f(max)}` : f((min ?? max)!);
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  if (code === 'INR') {
    if (per === 'mo') return `₹${span(k)}/mo`;
    const lakh = (n: number) => String(n >= 10_00_000 ? Math.round(n / 1_00_000) : Number((n / 1_00_000).toFixed(1)));
    return `₹${span(lakh)} LPA`;
  }
  if (code === 'USD' && per) return `$${span(k)}/${per}`;
  return `${span(k)}${code ? ` ${code}` : ''}${per && code !== 'USD' ? `/${per}` : ''}`;
}

export const LEVEL = { internship: 'Internship', new_grad: 'New grad' } as const;

export const DAILY_LIMIT = 5;
