import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Notice } from '../../components/Notice';
import { SwipeCard, type SwipeCardHandle } from '../../components/SwipeCard';
import { TAB_BAR_SPACE } from '../../components/TabBar';
import { alpha, Motif } from '../../design/Motif';
import { Poster } from '../../design/Poster';
import { DAILY_LIMIT, ink, usePaper } from '../../design/tokens';
import { Display, Mono, MonoBold, Serif } from '../../design/type';
import { countApplications, fetchFeed, recordSwipe } from '../../lib/api';
import { scoreJob, streamFit, wantedStreams, type Fit, type Seeker } from '../../lib/fit';
import { isDemo } from '../../lib/supabase';
import { useFits, useSeeker } from '../../lib/useSeeker';
import type { Job, SwipeDir } from '../../lib/types';

export default function Deck() {
  const p = usePaper();
  const { width } = useWindowDimensions();
  const [pile, setPile] = useState<Job[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  /** A swipe that didn't save, or a pile that didn't refill: said above the cards, which stay usable. */
  const [notice, setNotice] = useState<string | null>(null);
  const [sentToday, setSentToday] = useState(0);
  const top = useRef<SwipeCardHandle>(null);
  const queued = useRef<SwipeDir[]>([]);

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const lift = useSharedValue(0);

  const seeker = useSeeker();
  const seekerRef = useRef<Seeker | null | undefined>(undefined);
  useEffect(() => {
    seekerRef.current = seeker;
  }, [seeker]);
  const fits = useFits(pile, seeker);

  const swiped = useRef(new Set<string>());
  const printPile = useCallback(async () => {
    try {
      const { jobs, ranked } = await fetchFeed(30);
      // A swipe may not have reached the server yet, so drop anything already seen this session too.
      const fresh = jobs.filter((j) => !swiped.current.has(j.id));
      setPile(ranked ? fresh : byFit(fresh, seekerRef.current));
      setState('ready');
    } catch (e) {
      setError((e as Error).message);
      setState('error');
    }
  }, []);
  const load = useCallback(() => {
    setState('loading');
    setNotice(null);
    void printPile();
  }, [printPile]);

  // Wait for the profile so the very first pile is already sorted best fit first.
  const seekerReady = seeker !== undefined;
  useEffect(() => {
    if (seekerReady) void printPile();
  }, [seekerReady, printPile]);

  useFocusEffect(
    useCallback(() => {
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      countApplications(midnight)
        .then(setSentToday)
        .catch(() => {});
    }, []),
  );

  const onSwiped = useCallback((job: Job, dir: SwipeDir) => {
    swiped.current.add(job.id);
    setPile((d) => d.filter((j) => j.id !== job.id));
    if (dir === 'right') setSentToday((n) => n + 1);
    recordSwipe(job, dir).catch((e) => {
      // Not saved after a few tries: put the card back in the pile and say so, rather than losing it quietly.
      swiped.current.delete(job.id);
      if (dir === 'right') setSentToday((n) => Math.max(0, n - 1));
      setPile((d) => (d.some((j) => j.id === job.id) ? d : [...d.slice(0, 2), job, ...d.slice(2)]));
      setNotice((e as Error).message);
    });
  }, []);

  // The new top card is already sitting where the pile lifted it to; reset for the next one.
  const topId = pile[0]?.id;
  useEffect(() => {
    lift.value = 0;
    // A tap that arrived while the previous card was leaving applies to this one.
    const dir = queued.current[0];
    if (dir && topId) {
      queued.current = queued.current.slice(1);
      const t = setTimeout(() => top.current?.swipe(dir), 60);
      return () => clearTimeout(t);
    }
  }, [topId, lift]);

  const press = (dir: SwipeDir) => {
    if (!top.current?.swipe(dir) && queued.current.length < 3) queued.current = [...queued.current, dir];
  };

  useEffect(() => {
    if (state === 'ready' && pile.length === 2 && !isDemo) {
      fetchFeed(30).then(({ jobs, ranked }) => {
        const fresh = jobs.filter((m) => !swiped.current.has(m.id));
        setPile((d) => {
          const next = fresh.filter((m) => !d.some((j) => j.id === m.id));
          return [...d, ...(ranked ? next : byFit(next, seekerRef.current))];
        });
      }).catch(() => {}); // the last cards still work; an empty pile offers to reload
    }
  }, [pile.length, state]);

  // Colors are worked out here, not inside the worklet: a worklet runs on the UI thread and can't call
  // plain JS helpers like alpha() (on iOS/Android that is a native crash; web forgives it).
  const tintColors = [alpha(ink.pink.bg, p.dark ? 0.16 : 0.2), alpha(p.paper, 0), alpha(ink.green.bg, p.dark ? 0.16 : 0.2)];
  const tint = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(dragX.value, [-width * 0.35, 0, width * 0.35], tintColors),
  }));

  const [first, ...rest] = pile;
  const behind = rest.slice(0, 2);

  return (
    <View style={[styles.flex, { backgroundColor: p.paper }]}>
      <Animated.View style={[StyleSheet.absoluteFill, tint]} pointerEvents="none" />
      <SafeAreaView style={styles.flex} edges={['top']}>
        <Header sent={sentToday} left={pile.length} byFit={!!seeker?.skills.length} />

        {notice && (
          <View style={styles.notice}>
            <Notice text={notice} action="ok" onAction={() => setNotice(null)} />
          </View>
        )}

        <View style={styles.deck}>
          <Backdrop dragX={dragX} dragY={dragY} />
          {state === 'loading' ? (
            <Printing />
          ) : state === 'error' ? (
            <EmptyPile title="Jammed." line={error} action="Try again" onAction={load} />
          ) : !first ? (
            <EmptyPile title="That's the whole pile." line="Fresh prints land every morning." action="Reprint" onAction={load} />
          ) : (
            <View style={styles.flex}>
              {behind
                .map((job, i) => <PileCard key={job.id} job={job} fit={fits.get(job.id)} depth={i + 1} lift={lift} />)
                .reverse()}
              <SwipeCard
                key={first.id}
                ref={top}
                job={first}
                fit={fits.get(first.id)}
                dragX={dragX}
                dragY={dragY}
                lift={lift}
                onSwiped={onSwiped}
                onPress={(j) => router.push({ pathname: '/job/[id]', params: { id: j.id } })}
              />
            </View>
          )}
        </View>

        <Controls disabled={!first} left={Math.max(0, DAILY_LIMIT - sentToday)} onSwipe={press} />
        <View style={{ height: TAB_BAR_SPACE }} />
      </SafeAreaView>
    </View>
  );
}

/* ------------------------------------------------------------------ header */

function Header({ sent, left, byFit }: { sent: number; left: number; byFit: boolean }) {
  const p = usePaper();
  return (
    <View style={styles.header}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        <Display size={30} style={{ letterSpacing: -1.4 }}>swipe</Display>
        <Serif size={34} color={p.accent} style={{ marginLeft: -2, marginBottom: -3 }}>
          apply
        </Serif>
        {isDemo && (
          <View style={[styles.demo, { borderColor: p.ink }]}>
            <MonoBold style={{ fontSize: 9 }}>demo</MonoBold>
          </View>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 5 }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {Array.from({ length: DAILY_LIMIT }, (_, i) => (
            <View
              key={i}
              style={[
                styles.meter,
                { borderColor: p.ink, backgroundColor: i < sent ? ink.green.bg : 'transparent' },
                i < sent && { borderColor: ink.green.bg },
              ]}
            />
          ))}
        </View>
        <Mono color={p.inkSoft} style={{ fontSize: 10 }}>
          {Math.min(sent, DAILY_LIMIT)}/{DAILY_LIMIT} picked · {left} in pile
        </Mono>
        {byFit && (
          <MonoBold color={p.accent} style={{ fontSize: 9, marginTop: -4 }}>
            best fit first ↓
          </MonoBold>
        )}
      </View>
    </View>
  );
}

/** Only the student's streams, best fit first; keeps the feed's order (newest first) among equal scores. */
function byFit(jobs: Job[], seeker: Seeker | null | undefined): Job[] {
  const wanted = seeker ? wantedStreams(seeker.streams, seeker.skills) : [];
  if (wanted.length) jobs = jobs.filter((j) => streamFit(j, wanted).kind !== 'out');
  if (!seeker?.skills.length) return jobs;
  return jobs
    .map((j, i) => ({ j, i, s: scoreJob(j, seeker).score ?? 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.j);
}

/* ------------------------------------------------------------------ pile */

const PILE = [
  { scale: 1, y: 0, rot: 0 },
  { scale: 0.93, y: 18, rot: -3.5 },
  { scale: 0.86, y: 34, rot: 3 },
];

/** Cards underneath: offset and tilted like a messy stack of prints; they rise as the top card leaves. */
function PileCard({ job, fit, depth, lift }: { job: Job; fit?: Fit; depth: number; lift: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const from = PILE[depth];
    const to = PILE[depth - 1];
    const t = lift.value;
    return {
      transform: [
        { translateY: from.y + (to.y - from.y) * t },
        { rotate: `${from.rot + (to.rot - from.rot) * t}deg` },
        { scale: from.scale + (to.scale - from.scale) * t },
      ],
    };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <Poster job={job} fit={fit} />
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ backdrop words */

/** Giant words printed on the table under the pile; dragging the card uncovers them. */
function Backdrop({ dragX, dragY }: { dragX: SharedValue<number>; dragY: SharedValue<number> }) {
  const { width } = useWindowDimensions();
  const yes = useAnimatedStyle(() => ({
    opacity: interpolate(dragX.value, [10, width * 0.3], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: interpolate(dragX.value, [0, width * 0.3], [-30, 0], Extrapolation.CLAMP) }, { rotate: '-90deg' }],
  }));
  const nope = useAnimatedStyle(() => ({
    opacity: interpolate(-dragX.value, [10, width * 0.3], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: interpolate(-dragX.value, [0, width * 0.3], [30, 0], Extrapolation.CLAMP) }, { rotate: '90deg' }],
  }));
  const later = useAnimatedStyle(() => ({
    opacity: interpolate(-dragY.value, [10, 130], [0, 1], Extrapolation.CLAMP) * interpolate(Math.abs(dragX.value), [0, 80], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(-dragY.value, [0, 130], [30, 0], Extrapolation.CLAMP) }],
  }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.sideWord, { left: -width * 0.36 }, yes]}>
        <Display size={120} color={ink.green.bg} style={styles.wordText}>YES.</Display>
      </Animated.View>
      <Animated.View style={[styles.sideWord, { right: -width * 0.36 }, nope]}>
        <Display size={120} color={ink.pink.bg} style={styles.wordText}>NOPE</Display>
      </Animated.View>
      <Animated.View style={[styles.bottomWord, later]}>
        <Display size={96} color={ink.yellow.bg} style={styles.wordText}>LATER</Display>
      </Animated.View>
    </View>
  );
}

/* ------------------------------------------------------------------ controls */

function Controls({ disabled, left, onSwipe }: { disabled: boolean; left: number; onSwipe: (d: SwipeDir) => void }) {
  const p = usePaper();
  return (
    <View style={[styles.controls, { opacity: disabled ? 0.35 : 1 }]}>
      <Key label="Pass" glyph="←" onPress={() => onSwipe('left')} disabled={disabled} />
      <Key label="Later" glyph="↑" onPress={() => onSwipe('up')} disabled={disabled} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Apply"
        disabled={disabled}
        onPress={() => onSwipe('right')}
        style={({ pressed }) => [styles.apply, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.96 : 1 }, { rotate: pressed ? '-1deg' : '0deg' }] }]}
      >
        <View>
          <Display size={24} color={p.paper} style={{ letterSpacing: -0.6 }}>
            Apply
          </Display>
          <Mono color={alpha(p.paper, 0.6)} style={{ fontSize: 9 }}>
            we prep · you send
          </Mono>
        </View>
        <View style={[styles.applyArrow, { backgroundColor: ink.yellow.bg }]}>
          <Display size={22} color={ink.yellow.on}>→</Display>
        </View>
      </Pressable>
    </View>
  );
}

function Key({ label, glyph, onPress, disabled }: { label: string; glyph: string; onPress: () => void; disabled: boolean }) {
  const p = usePaper();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.key, { borderColor: p.ink, backgroundColor: pressed ? p.paperDeep : 'transparent', transform: [{ scale: pressed ? 0.94 : 1 }] }]}
    >
      <Display size={20}>{glyph}</Display>
      <Mono style={{ fontSize: 9, marginTop: -2 }}>{label}</Mono>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ empty / loading */

function EmptyPile({ title, line, action, onAction }: { title: string; line: string; action: string; onAction: () => void }) {
  const p = usePaper();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyArt, { borderColor: p.ink }]}>
        <Motif kind="arches" color={ink.lilac.bg} line={ink.orange.bg} seed={3} />
      </View>
      <Display size={38} style={{ textAlign: 'center' }}>{title}</Display>
      <Serif size={22} color={p.inkSoft} style={{ textAlign: 'center' }}>{line}</Serif>
      <Pressable onPress={onAction} style={[styles.reprint, { backgroundColor: p.ink }]}>
        <MonoBold color={p.paper}>{action} ↻</MonoBold>
      </Pressable>
    </View>
  );
}

/** Loading: three blank prints shuffling while the press warms up. */
function Printing() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withSequence(withTiming(1, { duration: 520 }), withSpring(0, { damping: 12 })), -1);
  }, [t]);
  const colors = [ink.blue.bg, ink.pink.bg, ink.yellow.bg];
  return (
    <View style={styles.empty}>
      <View style={{ width: 150, height: 190 }}>
        {colors.map((c, i) => (
          <PrintingSheet key={c} color={c} i={i} t={t} />
        ))}
      </View>
      <MonoBold style={{ marginTop: 26 }}>printing your pile…</MonoBold>
    </View>
  );
}

function PrintingSheet({ color, i, t }: { color: string; i: number; t: SharedValue<number> }) {
  const s = useAnimatedStyle(() => ({
    transform: [{ translateX: (i - 1) * 26 * t.value }, { rotate: `${(i - 1) * 9 * t.value}deg` }],
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: 14 }, s]} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 12 },
  demo: { borderWidth: 1.5, borderRadius: 4, paddingHorizontal: 4, marginLeft: 8, marginBottom: 6 },
  meter: { width: 14, height: 8, borderRadius: 2, borderWidth: 1.5 },
  notice: { paddingHorizontal: 18, paddingBottom: 10, maxWidth: 560, width: '100%', alignSelf: 'center' },
  deck: { flex: 1, paddingHorizontal: 18, maxWidth: 560, width: '100%', alignSelf: 'center' },
  sideWord: { position: 'absolute', top: 0, bottom: 0, width: '100%', justifyContent: 'center', alignItems: 'center' },
  bottomWord: { position: 'absolute', bottom: -18, left: 0, right: 0, alignItems: 'center' },
  wordText: { letterSpacing: -4 },
  controls: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6, maxWidth: 560, width: '100%', alignSelf: 'center' },
  key: { width: 62, height: 62, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  apply: { flex: 1, height: 62, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 18, paddingRight: 8 },
  applyArrow: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  emptyArt: { width: 180, height: 110, borderRadius: 14, borderWidth: 2, overflow: 'hidden', marginBottom: 14 },
  reprint: { marginTop: 14, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 99 },
});
