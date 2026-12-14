import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  LinearTransition,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SwipeCard, type SwipeCardHandle } from '../components/SwipeCard';
import { InkButton } from '../design/Buttons';
import { alpha } from '../design/Motif';
import { Stamp } from '../design/Stamp';
import { font, ink, INK_ORDER, usePaper, type InkName } from '../design/tokens';
import { Body, Display, Mono, MonoBold, Serif } from '../design/type';
import { completeOnboarding, fetchAnswers, fetchProfile, saveAnswers } from '../lib/api';
import { success, tick } from '../lib/haptics';
import { fetchResume, type Resume } from '../lib/resume';
import { isDemo } from '../lib/supabase';
import { RESUME, resumeStreams, STREAMS, streamLabel, WORK_COUNTRIES } from '../lib/fit';
import type { Job, JobLevel, SwipeDir } from '../lib/types';

const STEPS = ['swipe', 'hunt', 'work', 'where', 'papers', 'resume', 'ready'] as const;
type Step = (typeof STEPS)[number];

const YEARS = [2025, 2026, 2027, 2028, 2029, 2030];
// India first (most of our students), then the usual places people move to.
const CITIES = [
  'Bengaluru', 'Hyderabad', 'Pune', 'Delhi NCR', 'Mumbai', 'Chennai', 'Kolkata', 'Ahmedabad', 'Kochi', 'Jaipur',
  'Singapore', 'Dubai', 'London', 'New York', 'SF Bay Area', 'Toronto',
];

const COUNTRY_LABEL: Record<string, string> = {
  IN: 'India', US: 'United States', GB: 'United Kingdom', CA: 'Canada', SG: 'Singapore', AE: 'UAE',
  DE: 'Germany', IE: 'Ireland', NL: 'Netherlands', AU: 'Australia', JP: 'Japan', FR: 'France',
};

const TUTORIAL_JOB: Job = {
  id: 'onboarding-card',
  company_name: 'SwipeApply',
  ats: 'greenhouse',
  title: 'Your first swipe. Drag me right →',
  level: 'internship',
  location: 'Wherever you are',
  remote: true,
  description: 'Right means apply. Left means pass. Up saves it for later. That’s the whole app.',
  apply_url: 'https://example.com',
  grad_years: [],
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  posted_at: new Date().toISOString(),
};

/** First-run setup. `?redo=1` (from the You tab) starts at the questions and returns there when done. */
export default function Onboarding() {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const { redo } = useLocalSearchParams<{ redo?: string }>();
  const [i, setI] = useState(redo ? 1 : 0);
  const [dir, setDir] = useState(1);
  const step: Step = STEPS[i];

  const [levels, setLevels] = useState<JobLevel[]>(['internship', 'new_grad']);
  const [year, setYear] = useState<number | null>(null);
  const [streams, setStreams] = useState<string[]>([RESUME]);
  const [skills, setSkills] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [remoteOk, setRemoteOk] = useState(true);
  const [countries, setCountries] = useState<string[]>(['IN']);
  const [abroad, setAbroad] = useState<boolean | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Prefill from what we already know (a redo, or a resume proofed before onboarding).
  useEffect(() => {
    Promise.all([fetchProfile(), fetchAnswers().catch(() => ({}) as Record<string, string>)])
      .then(([pr, ans]) => {
        if (pr.job_levels?.length) setLevels(pr.job_levels);
        setYear(pr.grad_year);
        setCities(pr.locations ?? []);
        if (pr.onboarded_at) setStreams(pr.streams ?? []); // a redo keeps their pick, even "none"
        setSkills(pr.skills ?? []);
        setRemoteOk(pr.remote_ok);
        const saved = pr.work_countries?.length ? pr.work_countries : ans.work_countries?.split(',').filter(Boolean);
        if (saved?.length) setCountries(saved);
        setAbroad(pr.open_abroad ?? (ans.open_abroad ? ans.open_abroad === 'yes' : null));
      })
      .catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchResume().then(setResume).catch(() => {});
    }, []),
  );

  const go = (d: 1 | -1) => {
    tick();
    setDir(d);
    setI((x) => Math.max(0, Math.min(STEPS.length - 1, x + d)));
  };

  const canNext =
    step === 'hunt' ? levels.length > 0 && year != null : step === 'papers' ? countries.length > 0 && (abroad != null || WORK_COUNTRIES.every((c) => countries.includes(c))) : true;

  const finish = async () => {
    setSaving(true);
    setError(null);
    try {
      // Saved as answers too: application forms ask "Are you authorized to work in …?" country by country.
      await saveAnswers({
        work_countries: countries.join(','),
        ...(abroad != null ? { open_abroad: abroad ? 'yes' : 'no' } : {}),
      });
      await completeOnboarding({
        job_levels: levels,
        grad_year: year,
        locations: cities,
        streams,
        remote_ok: remoteOk,
        work_countries: countries,
        open_abroad: abroad,
      });
      success();
      if (redo && router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const entering = (dir > 0 ? SlideInRight : SlideInLeft).springify().damping(20).stiffness(160);
  const exiting = (dir > 0 ? SlideOutLeft : SlideOutRight).duration(180);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.paper }} edges={['top']}>
      <Progress index={i} />

      <View style={{ flex: 1, overflow: 'hidden' }}>
        <Animated.View key={step} entering={entering} exiting={exiting} style={{ flex: 1 }}>
          {step === 'swipe' && <SwipeStep onDone={() => go(1)} />}
          {step === 'hunt' && <HuntStep levels={levels} setLevels={setLevels} year={year} setYear={setYear} />}
          {step === 'work' && <WorkStep streams={streams} setStreams={setStreams} skills={skills} resume={resume} />}
          {step === 'where' && <WhereStep cities={cities} setCities={setCities} remoteOk={remoteOk} setRemoteOk={setRemoteOk} />}
          {step === 'papers' && <PapersStep countries={countries} setCountries={setCountries} abroad={abroad} setAbroad={setAbroad} />}
          {step === 'resume' && <ResumeStep resume={resume} />}
          {step === 'ready' && (
            <ReadyStep levels={levels} year={year} streams={streams} cities={cities} remoteOk={remoteOk} countries={countries} abroad={abroad} resume={resume} />
          )}
        </Animated.View>
      </View>

      {step !== 'swipe' && (
        <View style={[styles.bar, { borderColor: p.rule, paddingBottom: Math.max(insets.bottom, 16) }]}>
          {error && <MonoBold color={ink.pink.bg} style={{ marginBottom: 8 }}>{error}</MonoBold>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            {(i > 1 || (i === 1 && !redo)) && (
              <Pressable onPress={() => go(-1)} hitSlop={12} style={styles.back}>
                <MonoBold>← back</MonoBold>
              </Pressable>
            )}
            {step === 'resume' && !resume && (
              <Pressable onPress={() => go(1)} hitSlop={12} style={styles.back}>
                <Mono color={p.inkSoft}>skip for now</Mono>
              </Pressable>
            )}
            <View style={{ flex: 1, flexDirection: 'row' }}>
              {step === 'ready' ? (
                <InkButton label="Start swiping" sub={redo ? 'saves your changes' : 'your pile is ready'} busy={saving} onPress={finish} />
              ) : step === 'resume' && !resume ? (
                <InkButton label="Add resume" sub="pdf · about ten seconds" onPress={() => router.push('/resume')} />
              ) : (
                <InkButton label="Next" sub={`step ${i} of ${STEPS.length - 1}`} disabled={!canNext} onPress={() => go(1)} />
              )}
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------ chrome */

/** A strip of ticket stubs: torn off (ink) as you go, yellow for where you are. */
function Progress({ index }: { index: number }) {
  const p = usePaper();
  return (
    <View style={styles.progress}>
      {STEPS.map((s, k) => (
        <Animated.View
          key={s}
          layout={LinearTransition.springify()}
          style={[
            styles.stub,
            {
              flex: k === index ? 2.2 : 1,
              backgroundColor: k < index ? p.ink : k === index ? ink.yellow.bg : 'transparent',
              borderColor: k <= index ? (k === index ? ink.yellow.bg : p.ink) : p.rule,
            },
          ]}
        />
      ))}
    </View>
  );
}

function Title({ kicker, title, line }: { kicker: string; title: string; line: string }) {
  const p = usePaper();
  return (
    <Animated.View entering={FadeInDown.delay(80).springify().damping(16)} style={{ marginBottom: 22 }}>
      <MonoBold color={p.inkSoft}>{kicker}</MonoBold>
      <Display size={46} style={{ letterSpacing: -1.8, marginTop: 6 }}>{title}</Display>
      <Serif size={21} color={p.inkSoft} style={{ marginTop: 4 }}>{line}</Serif>
    </Animated.View>
  );
}

function Tile({ on, color, title, line, onPress, round }: { on: boolean; color: InkName; title: string; line?: string; onPress: () => void; round?: boolean }) {
  const p = usePaper();
  const c = ink[color];
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      onPress={() => (tick(), onPress())}
      style={({ pressed }) => [
        round ? styles.chip : styles.tile,
        { borderColor: on ? c.bg : p.ink, backgroundColor: on ? c.bg : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }, { rotate: on && !round ? '-1deg' : '0deg' }] },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Body size={round ? 15 : 20} color={on ? c.on : p.ink} style={{ fontFamily: round ? font.displaySemi : font.display, letterSpacing: round ? 0 : -0.4 }}>
          {title}
        </Body>
        {!round && (
          <View style={[styles.check, { borderColor: on ? c.on : p.ink, backgroundColor: on ? c.on : 'transparent' }]}>
            {on && <MonoBold color={c.bg} style={{ fontSize: 11, letterSpacing: 0 }}>✓</MonoBold>}
          </View>
        )}
      </View>
      {line && <Body size={14} color={on ? c.on : p.inkSoft} style={{ marginTop: 2 }}>{line}</Body>}
    </Pressable>
  );
}

/* ------------------------------------------------------------------ 0. first swipe */

function SwipeStep({ onDone }: { onDone: () => void }) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const lift = useSharedValue(0);
  const card = useRef<SwipeCardHandle>(null);
  const [round, setRound] = useState(0);
  const [quip, setQuip] = useState<string | null>(null);

  const onSwiped = (_: Job, d: SwipeDir) => {
    if (d === 'right') return onDone();
    setQuip(d === 'left' ? 'Ha, that’s a pass. Applying is to the right →' : 'Saved for later! Now try right →');
    setRound((r) => r + 1); // deal the card again
  };

  return (
    <View style={{ flex: 1, paddingHorizontal: 20, paddingBottom: insets.bottom + 16 }}>
      <Animated.View entering={FadeInDown.springify().damping(16)}>
        <MonoBold color={p.inkSoft}>welcome to the press</MonoBold>
        <Display size={44} style={{ letterSpacing: -1.6, marginTop: 6 }}>One card, one job.</Display>
      </Animated.View>
      <View style={{ flex: 1, marginVertical: 18 }}>
        <SwipeCard
          key={round}
          ref={card}
          job={TUTORIAL_JOB}
          facts={[
            ['Right →', 'Apply'],
            ['← Left', 'Pass'],
            ['↑ Up', 'Save for later'],
            ['Tap', 'Read the posting'],
          ]}
          dragX={dragX}
          dragY={dragY}
          lift={lift}
          onSwiped={onSwiped}
          onPress={() => card.current?.swipe('right')}
        />
      </View>
      <Animated.View key={quip ?? 'hint'} entering={FadeIn} style={{ alignItems: 'center', gap: 8 }}>
        <Serif size={20} color={quip ? p.accent : p.inkSoft} style={{ textAlign: 'center' }}>
          {quip ?? 'Drag the card right to begin. Left passes, up saves.'}
        </Serif>
        <Pressable onPress={() => card.current?.swipe('right')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Begin">
          <Mono color={p.inkSoft}>or tap here to begin</Mono>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/* ------------------------------------------------------------------ 1. what */

function HuntStep(props: { levels: JobLevel[]; setLevels: (l: JobLevel[]) => void; year: number | null; setYear: (y: number) => void }) {
  const p = usePaper();
  const toggle = (l: JobLevel) =>
    props.setLevels(props.levels.includes(l) ? props.levels.filter((x) => x !== l) : [...props.levels, l]);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Title kicker="1 · the hunt" title="What are you after?" line="Pick one or both. You can change this anytime." />
      <View style={{ gap: 12 }}>
        <Tile on={props.levels.includes('internship')} color="pink" title="Internships" line="Summer, fall, co-ops." onPress={() => toggle('internship')} />
        <Tile on={props.levels.includes('new_grad')} color="green" title="New-grad roles" line="Full-time, starting after you graduate." onPress={() => toggle('new_grad')} />
      </View>
      <MonoBold style={{ marginTop: 30, marginBottom: 10 }}>graduating</MonoBold>
      <View style={styles.years}>
        {YEARS.map((y) => {
          const on = props.year === y;
          return (
            <Pressable
              key={y}
              onPress={() => (tick(), props.setYear(y))}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Class of ${y}`}
              style={[styles.year, { borderColor: p.ink, backgroundColor: on ? p.ink : 'transparent' }]}
            >
              <Display size={26} color={on ? ink.yellow.bg : p.ink}>’{String(y).slice(-2)}</Display>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ 2. the work */

function WorkStep(props: { streams: string[]; setStreams: (s: string[]) => void; skills: string[]; resume: Resume | null }) {
  const p = usePaper();
  const toggle = (id: string) => props.setStreams(props.streams.includes(id) ? props.streams.filter((x) => x !== id) : [...props.streams, id]);
  const skills = props.resume?.parsed?.skills?.length ? props.resume.parsed.skills : props.skills;
  const read = resumeStreams(skills);
  const groups: [string, typeof STREAMS][] = [
    ['tech', STREAMS.filter((s) => s.tech)],
    ['everything else', STREAMS.filter((s) => !s.tech)],
  ];
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Title kicker="2 · the work" title="What do you want to work on?" line="Jobs outside your picks leave the deck. Pick none to see everything." />
      <Tile
        on={props.streams.includes(RESUME)}
        color="yellow"
        title="Match my resume"
        line={read.length ? `Your skills say: ${read.map(streamLabel).join(', ')}` : 'We’ll read your streams from the skills on your resume.'}
        onPress={() => toggle(RESUME)}
      />
      {groups.map(([name, list]) => (
        <View key={name}>
          <MonoBold style={{ marginTop: 24, marginBottom: 10 }}>{name}</MonoBold>
          <Animated.View layout={LinearTransition.springify().damping(18)} style={styles.chips}>
            {list.map((s, k) => (
              <Tile key={s.id} round on={props.streams.includes(s.id)} color={INK_ORDER[k % INK_ORDER.length]} title={s.label} onPress={() => toggle(s.id)} />
            ))}
          </Animated.View>
        </View>
      ))}
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ 3. where */

function WhereStep(props: { cities: string[]; setCities: (c: string[]) => void; remoteOk: boolean; setRemoteOk: (b: boolean) => void }) {
  const p = usePaper();
  const [draft, setDraft] = useState('');
  const all = [...CITIES, ...props.cities.filter((c) => !CITIES.includes(c))];
  const toggle = (c: string) => props.setCities(props.cities.includes(c) ? props.cities.filter((x) => x !== c) : [...props.cities, c]);
  const add = () => {
    const c = draft.trim().replace(/\s+/g, ' ');
    if (c && !props.cities.some((x) => x.toLowerCase() === c.toLowerCase())) props.setCities([...props.cities, c]);
    setDraft('');
  };
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Title kicker="3 · the map" title="Where to?" line="Jobs in your cities get a boost. Pick none and we’ll treat everywhere the same." />
      <Animated.View layout={LinearTransition.springify().damping(18)} style={styles.chips}>
        {all.map((c, k) => (
          <Tile key={c} round on={props.cities.includes(c)} color={INK_ORDER[k % INK_ORDER.length]} title={c} onPress={() => toggle(c)} />
        ))}
      </Animated.View>
      <View style={[styles.addRow, { borderColor: p.ink }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder="another city"
          placeholderTextColor={alpha(p.ink, 0.35)}
          returnKeyType="done"
          style={[styles.addInput, { color: p.ink }]}
        />
        <Pressable onPress={add} style={[styles.addBtn, { backgroundColor: p.ink }]}>
          <MonoBold color={p.paper}>+ add</MonoBold>
        </Pressable>
      </View>
      <View style={{ marginTop: 22 }}>
        <Tile on={props.remoteOk} color="lilac" title="Remote is fine" line="Remote roles count wherever they’re based." onPress={() => props.setRemoteOk(!props.remoteOk)} />
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ 3. work authorization */

function PapersStep(props: {
  countries: string[];
  setCountries: (c: string[]) => void;
  abroad: boolean | null;
  setAbroad: (b: boolean) => void;
}) {
  const p = usePaper();
  const toggle = (c: string) => {
    tick();
    props.setCountries(props.countries.includes(c) ? props.countries.filter((x) => x !== c) : [...props.countries, c]);
  };
  const outside = WORK_COUNTRIES.filter((c) => !props.countries.includes(c)).length > 0;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Title
        kicker="4 · the paperwork"
        title="Where can you work?"
        line="Countries where you can work without a visa. Applications ask, and we answer exactly what you pick."
      />
      <Animated.View layout={LinearTransition.springify().damping(18)} style={styles.chips}>
        {WORK_COUNTRIES.map((c, k) => (
          <Tile key={c} round on={props.countries.includes(c)} color={INK_ORDER[k % INK_ORDER.length]} title={COUNTRY_LABEL[c] ?? c} onPress={() => toggle(c)} />
        ))}
      </Animated.View>
      {props.countries.length > 0 && outside && (
        <Animated.View entering={FadeInDown.springify().damping(16)} style={{ marginTop: 26 }}>
          <Display size={26} style={{ letterSpacing: -0.6 }}>Show jobs in other countries too?</Display>
          <Body size={15} color={p.inkSoft} style={{ marginTop: 4 }}>
            You’d need a work visa. Jobs that say they won’t sponsor one get flagged on the card.
          </Body>
          <View style={{ gap: 10, marginTop: 12 }}>
            <Tile on={props.abroad === true} color="yellow" title="Yes, if they sponsor visas" onPress={() => props.setAbroad(true)} />
            <Tile on={props.abroad === false} color="mint" title={`No, only ${props.countries.map((c) => COUNTRY_LABEL[c] ?? c).join(' / ')}`} onPress={() => props.setAbroad(false)} />
          </View>
        </Animated.View>
      )}
      <Mono color={p.inkSoft} style={{ marginTop: 22, textTransform: 'none', letterSpacing: 0.2, lineHeight: 16 }}>
        Private to you. Used only to fill the standard work-authorization questions on your applications.
      </Mono>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ 4. resume */

function ResumeStep({ resume }: { resume: Resume | null }) {
  const p = usePaper();
  const done = resume?.status === 'confirmed';
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Title kicker="5 · the source" title="Feed the press." line="Your resume powers the fit score and every application. You check what we read." />
      {resume ? (
        <Animated.View entering={ZoomIn.springify().damping(14)}>
          <Pressable onPress={() => router.push('/resume')} style={[styles.resumeCard, { borderColor: p.ink }]}>
            <View style={[styles.pdf, { backgroundColor: ink.orange.bg }]}>
              <Display size={18} color={ink.orange.on}>PDF</Display>
            </View>
            <View style={{ flex: 1 }}>
              <Display size={18} numberOfLines={1} style={{ letterSpacing: -0.4 }}>{resume.file_name ?? 'Resume'}</Display>
              <Serif size={17} color={p.inkSoft}>
                {done ? `${resume.parsed?.skills.length ?? 0} skills proofed` : 'Tap to check the proof'}
              </Serif>
            </View>
            <View style={[styles.badge, { borderColor: done ? ink.green.bg : ink.yellow.bg }]}>
              <MonoBold style={{ fontSize: 9 }}>{done ? 'proofed' : 'check'}</MonoBold>
            </View>
          </Pressable>
        </Animated.View>
      ) : (
        <View style={[styles.empty, { borderColor: p.ink }]}>
          <Display size={54} color={ink.orange.bg}>PDF</Display>
          <Body color={p.inkSoft} style={{ textAlign: 'center' }}>
            No resume yet. Without one, cards show “fit ?” instead of a score.
          </Body>
        </View>
      )}
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ 5. ready */

function ReadyStep(props: {
  levels: JobLevel[];
  year: number | null;
  streams: string[];
  cities: string[];
  remoteOk: boolean;
  countries: string[];
  abroad: boolean | null;
  resume: Resume | null;
}) {
  const p = usePaper();
  const s = useSharedValue(2.4);
  const o = useSharedValue(0);
  useEffect(() => {
    s.value = withSpring(1, { damping: 9, stiffness: 180 });
    o.value = withTiming(1, { duration: 160 });
    const t = setTimeout(success, 180);
    return () => clearTimeout(t);
  }, [s, o]);
  const stamp = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: s.value }] }));

  const lines: [string, string][] = [
    ['hunting', props.levels.map((l) => (l === 'internship' ? 'internships' : 'new grad')).join(' + ')],
    ['class of', props.year ? `’${String(props.year).slice(-2)}` : '—'],
    ['streams', props.streams.length ? props.streams.map(streamLabel).join(', ') : 'everything'],
    ['cities', props.cities.length ? props.cities.join(', ') : 'anywhere'],
    ['remote', props.remoteOk ? 'yes' : 'no'],
    ['can work in', props.countries.length ? props.countries.map((c) => COUNTRY_LABEL[c] ?? c).join(', ') : '—'],
    ['jobs abroad', props.abroad ? 'if they sponsor' : 'no'],
    ['resume', props.resume?.status === 'confirmed' ? 'proofed ✓' : props.resume ? 'needs a check' : 'later'],
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <MonoBold color={p.inkSoft}>6 · all set</MonoBold>
          <Display size={50} style={{ letterSpacing: -2, marginTop: 6 }}>You’re on the press.</Display>
        </View>
        <Animated.View style={[{ marginTop: -6, marginRight: -26, transform: [{ scale: 0.7 }] }]}>
          <Animated.View style={stamp}>
            <Stamp label="READY" color={ink.green.bg} tilt={12} />
          </Animated.View>
        </Animated.View>
      </View>

      <View style={[styles.receipt, { backgroundColor: p.dark ? '#24221D' : '#FFFDF7', borderColor: p.rule }]}>
        <MonoBold style={{ textAlign: 'center' }}>— your setup —</MonoBold>
        {lines.map(([k, v], n) => (
          <Animated.View key={k} entering={FadeInDown.delay(120 + n * 60)} style={[styles.receiptRow, { borderColor: p.rule }]}>
            <Mono color={p.inkSoft}>{k}</Mono>
            <Mono style={{ flex: 1, textAlign: 'right', textTransform: 'none', fontFamily: font.monoBold }}>{v}</Mono>
          </Animated.View>
        ))}
        <Mono color={p.inkSoft} style={{ textAlign: 'center', marginTop: 10, textTransform: 'none' }}>
          Change any of this later on the You tab.
        </Mono>
      </View>
      {isDemo && (
        <Mono color={p.inkSoft} style={{ marginTop: 14, textTransform: 'none', textAlign: 'center' }}>
          Demo mode: only “finished setup” is remembered between visits.
        </Mono>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14 },
  stub: { height: 10, borderRadius: 3, borderWidth: 1.5 },
  page: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40 },
  tile: { borderWidth: 2, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14 },
  chip: { borderWidth: 2, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8 },
  check: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  years: { flexDirection: 'row', gap: 6 },
  year: { flex: 1, height: 62, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderRadius: 14, marginTop: 14, paddingLeft: 12, overflow: 'hidden' },
  addInput: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 12 },
  addBtn: { paddingHorizontal: 14, alignSelf: 'stretch', justifyContent: 'center' },
  resumeCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 2, borderRadius: 20, padding: 14 },
  pdf: { width: 52, height: 64, borderRadius: 8, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-3deg' }] },
  badge: { borderWidth: 2, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, transform: [{ rotate: '-5deg' }] },
  empty: { borderWidth: 2.5, borderStyle: 'dashed', borderRadius: 24, padding: 28, alignItems: 'center', gap: 8 },
  receipt: { marginTop: 22, borderWidth: 1, borderRadius: 6, padding: 16, transform: [{ rotate: '0.6deg' }] },
  receiptRow: { flexDirection: 'row', gap: 12, paddingVertical: 8, borderBottomWidth: 1.5, borderStyle: 'dashed' },
  bar: { borderTopWidth: 1, paddingHorizontal: 18, paddingTop: 12 },
  back: { paddingVertical: 10, paddingHorizontal: 4 },
});
