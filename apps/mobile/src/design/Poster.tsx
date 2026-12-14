import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { fitLabel, type Fit } from '../lib/fit';
import type { Job } from '../lib/types';
import { experienceLabel } from '../../../../supabase/functions/_shared/experience.ts';
import { alpha, Motif } from './Motif';
import { ago, hash, inkFor, motifFor, pay, ticketNo, usePaper } from './tokens';
import { Body, Display, Mono, MonoBold, Misprint, Serif } from './type';

const REASON_ROW = 25;

/** Font size that lets the company name fill the poster width without wrapping mid-word. */
const nameSize = (name: string, compact: boolean) => {
  const longest = Math.max(...name.split(' ').map((w) => w.length));
  const s = Math.min(compact ? 40 : 78, Math.max(compact ? 22 : 40, (compact ? 190 : 330) / Math.max(longest, 4)));
  return Math.round(s);
};

/**
 * A job, printed as a riso ticket-poster:
 * stub row · art panel · huge misprinted company · serif role · fact grid · perforation · tear-off stub.
 */
export function Poster({
  job,
  compact = false,
  fit,
  live = false,
  facts,
}: {
  job: Job;
  compact?: boolean;
  fit?: Fit | null;
  live?: boolean;
  /** Replaces the four facts in the grid (used by the onboarding tutorial card). */
  facts?: [string, string][];
}) {
  const p = usePaper();
  const [rows, setRows] = useState(3);
  const c = inkFor(job.company_name);
  const fg = c.on;
  const faint = alpha(fg, 0.22);
  const money = pay(job.salary_min, job.salary_max, job.salary_currency);
  const where = job.remote ? (job.location?.match(/remote/i) ? job.location : `${job.location ?? ''} · Remote`) : job.location;

  return (
    <View style={[styles.card, { backgroundColor: c.bg }, compact ? styles.compact : styles.full]}>
      {/* stub row */}
      <View style={styles.row}>
        <MonoBold color={fg}>Nº {ticketNo(job.id)}</MonoBold>
        {compact && fit?.score != null ? (
          <MonoBold color={fg}>{fit.score}% fit</MonoBold>
        ) : (
          <Mono color={fg}>{ago(job.posted_at) ?? 'new'}</Mono>
        )}
      </View>

      {/* art panel */}
      <View style={[styles.art, { borderColor: fg, backgroundColor: alpha(fg, 0.06) }, compact && { height: 86, minHeight: 0 }]}>
        <Motif kind={motifFor(job.company_name)} color={c.partner} line={fg} seed={hash(job.company_name)} />
        <View style={[styles.sticker, { backgroundColor: fg }, compact && styles.stickerSmall]}>
          <MonoBold color={c.bg} style={{ fontSize: compact ? 8 : 10, lineHeight: compact ? 10 : 12, letterSpacing: 0.6, textAlign: 'center' }}>
            {job.level === 'internship' ? 'INTERN\nROLE' : 'NEW\nGRAD'}
          </MonoBold>
        </View>
        {!compact && fit !== undefined && <FitBadge fit={fit} fg={fg} bg={c.bg} live={live} />}
      </View>

      {/* headline */}
      <View style={{ marginTop: compact ? 10 : 16 }}>
        <Misprint size={nameSize(job.company_name, compact)} color={fg} shadow={c.partner} offset={compact ? 2 : 4} numberOfLines={2}>
          {job.company_name}
        </Misprint>
        <Serif color={fg} size={compact ? 18 : 27} numberOfLines={compact ? 2 : 3} style={{ marginTop: 4 }}>
          {job.title}
        </Serif>
      </View>

      {!compact && fit?.reasons.length ? (
        <View
          style={styles.reasons}
          // Show only the reasons that fit whole: a long title leaves room for fewer.
          onLayout={(e) => setRows(Math.max(1, Math.min(3, Math.floor((e.nativeEvent.layout.height - 14) / REASON_ROW))))}
        >
          {fit.reasons.slice(0, rows).map((r) => (
            <View key={r.text} style={styles.reason}>
              <View style={[styles.tick, r.ok ? { backgroundColor: fg } : { borderWidth: 1.5, borderColor: fg }]}>
                <MonoBold color={r.ok ? c.bg : fg} style={{ fontSize: 9, lineHeight: 11, letterSpacing: 0 }}>
                  {r.ok ? '✓' : '✕'}
                </MonoBold>
              </View>
              <Body color={fg} size={14} numberOfLines={1} style={{ flex: 1, lineHeight: 19, fontFamily: 'BricolageGrotesque_500Medium' }}>
                {r.text}
              </Body>
            </View>
          ))}
        </View>
      ) : !compact && (
        <View style={{ flex: 1, minHeight: 8, justifyContent: 'center', overflow: 'hidden', paddingVertical: 10 }}>
          {!!job.description && (
            <Body color={fg} size={14} numberOfLines={2} style={{ opacity: 0.82, lineHeight: 20 }}>
              {job.description.replace(/\s*\n+\s*/g, ' ')}
            </Body>
          )}
        </View>
      )}

      {/* fact grid */}
      {!compact && (
        <View style={[styles.grid, { borderColor: faint }]}>
          {(
            facts ?? [
              ['Where', where ?? '—'],
              ['Pay', money ?? 'Not listed'],
              ['Class of', job.grad_years.length ? job.grad_years.join(' · ') : 'Any'],
              ['Experience', experienceLabel(job.description)],
            ]
          ).map(([label, value], k) => (
            <Fact key={label} label={label} value={value} fg={fg} faint={faint} right={k % 2 === 1} bottom={k >= 2} />
          ))}
        </View>
      )}

      {/* perforation + stub */}
      {!compact && (
        <>
          <View style={styles.perf}>
            <View style={[styles.notch, { left: -32, backgroundColor: p.paper }]} />
            {Array.from({ length: 22 }, (_, i) => (
              <View key={i} style={[styles.hole, { backgroundColor: alpha(fg, 0.35) }]} />
            ))}
            <View style={[styles.notch, { right: -32, backgroundColor: p.paper }]} />
          </View>
          <View style={styles.row}>
            <Mono color={fg}>← pass</Mono>
            <Mono color={fg}>tap · read</Mono>
            <MonoBold color={fg}>apply →</MonoBold>
          </View>
        </>
      )}
    </View>
  );
}

/** Solid ink label on the art panel: the fit number, counting up when the card reaches the top. */
function FitBadge({ fit, fg, bg, live }: { fit: Fit | null; fg: string; bg: string; live: boolean }) {
  const target = fit?.score ?? null;
  const [shown, setShown] = useState(live ? 0 : (target ?? 0));

  useEffect(() => {
    if (target == null) return;
    if (!live) {
      setShown(target);
      return;
    }
    let raf = 0;
    const start = Date.now();
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / 650);
      setShown(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, live]);

  if (target == null) {
    return (
      <View style={[styles.fit, { borderWidth: 2, borderColor: fg, backgroundColor: alpha(bg, 0.85) }]}>
        <MonoBold color={fg} style={{ fontSize: 10 }}>fit ?</MonoBold>
        <Mono color={fg} style={{ fontSize: 8, lineHeight: 10 }}>add your resume</Mono>
      </View>
    );
  }
  return (
    <View style={[styles.fit, { backgroundColor: fg }]} accessibilityLabel={`${target} percent fit, ${fitLabel(target)}`}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <Display size={38} color={bg} style={{ letterSpacing: -1.5 }}>{shown}</Display>
        <MonoBold color={bg} style={{ marginTop: 4, marginLeft: 1 }}>%</MonoBold>
      </View>
      <Mono color={bg} style={{ fontSize: 9, lineHeight: 10, marginTop: -2 }}>{fitLabel(target)}</Mono>
    </View>
  );
}

function Fact({ label, value, fg, faint, right, bottom }: { label: string; value: string; fg: string; faint: string; right?: boolean; bottom?: boolean }) {
  return (
    <View
      style={[
        styles.fact,
        { borderColor: faint },
        !right && { borderRightWidth: StyleSheet.hairlineWidth * 2 },
        !bottom && { borderBottomWidth: StyleSheet.hairlineWidth * 2 },
      ]}
    >
      <Mono color={fg} style={{ opacity: 0.7, fontSize: 10 }}>
        {label}
      </Mono>
      <Body color={fg} size={15} numberOfLines={2} style={{ fontFamily: 'BricolageGrotesque_600SemiBold', marginTop: 2 }}>
        {value}
      </Body>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, padding: 18, overflow: 'hidden' },
  full: { flex: 1 },
  compact: { padding: 12, borderRadius: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  art: {
    height: '30%',
    minHeight: 120,
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 2,
    overflow: 'hidden',
  },
  sticker: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 62,
    height: 62,
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
    transform: [{ rotate: '12deg' }],
  },
  stickerSmall: { width: 46, height: 46, top: 6, right: 6, padding: 3 },
  fit: { position: 'absolute', left: 10, bottom: 10, borderRadius: 12, paddingHorizontal: 10, paddingTop: 4, paddingBottom: 6, transform: [{ rotate: '-3deg' }] },
  reasons: { flex: 1, minHeight: REASON_ROW + 14, justifyContent: 'center', gap: 6, paddingVertical: 7, overflow: 'hidden' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tick: { width: 17, height: 17, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 12 },
  fact: { width: '50%', paddingHorizontal: 12, paddingVertical: 9 },
  perf: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
    height: 24,
  },
  hole: { width: 5, height: 5, borderRadius: 9 },
  notch: { position: 'absolute', width: 28, height: 28, borderRadius: 99, top: -2 },
});
