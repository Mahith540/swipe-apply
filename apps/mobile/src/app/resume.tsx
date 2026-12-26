import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  LinearTransition,
  ZoomIn,
  ZoomOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { InkButton, OutlineKey } from '../design/Buttons';
import { alpha, Motif } from '../design/Motif';
import { Stamp } from '../design/Stamp';
import { font, ink, INK_ORDER, usePaper } from '../design/tokens';
import { Body, Display, Mono, MonoBold, Serif } from '../design/type';
import { success, thud, tick } from '../lib/haptics';
import { confirmResume, fetchResume, pickResume, uploadAndParse, type ParsedResume, type Resume } from '../lib/resume';
import { isDemo } from '../lib/supabase';

const close = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

type Stage = { kind: 'loading' } | { kind: 'empty' } | { kind: 'printing'; file: string } | { kind: 'proof'; resume: Resume } | { kind: 'error'; message: string };

/** Resume: feed a PDF into the press, then check the proof. */
export default function ResumeScreen() {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });

  useEffect(() => {
    fetchResume()
      .then((r) => setStage(r?.parsed ? { kind: 'proof', resume: r } : { kind: 'empty' }))
      .catch((e) => setStage({ kind: 'error', message: (e as Error).message }));
  }, []);

  const choose = useCallback(async () => {
    try {
      const file = await pickResume();
      if (!file) return;
      tick();
      setStage({ kind: 'printing', file: file.name });
      const resume = await uploadAndParse(file);
      thud();
      setStage({ kind: 'proof', resume });
    } catch (e) {
      setStage({ kind: 'error', message: (e as Error).message });
    }
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
        <MonoBold color={p.inkSoft}>your resume</MonoBold>
        <Pressable onPress={close} hitSlop={12} style={[styles.close, { backgroundColor: p.ink }]}>
          <MonoBold color={p.paper} style={{ fontSize: 14 }}>✕</MonoBold>
        </Pressable>
      </View>

      {stage.kind === 'loading' && <View style={{ flex: 1 }} />}
      {stage.kind === 'empty' && <Feed onChoose={choose} />}
      {stage.kind === 'printing' && <Press file={stage.file} />}
      {stage.kind === 'error' && <Jam message={stage.message} onRetry={choose} />}
      {stage.kind === 'proof' && <Proof resume={stage.resume} onReplace={choose} />}
    </View>
  );
}

/* ------------------------------------------------------------------ empty: feed the press */

function Feed({ onChoose }: { onChoose: () => void }) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, padding: 20, paddingBottom: insets.bottom + 20, justifyContent: 'space-between' }}>
      <Animated.View entering={FadeInDown.springify().damping(15)}>
        <Display size={52} style={{ letterSpacing: -2 }}>Feed the press.</Display>
        <Serif size={24} color={p.inkSoft} style={{ marginTop: 4 }}>
          One PDF. We read it, you check it, and every application starts from it.
        </Serif>
      </Animated.View>

      <Animated.View entering={FadeIn.delay(150)}>
        <Pressable onPress={onChoose} style={({ pressed }) => [styles.slot, { borderColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
          <View style={styles.slotArt}>
            <Motif kind="blocks" color={ink.orange.bg} line={ink.blue.bg} seed={4} />
          </View>
          <Display size={44} color={p.ink}>PDF</Display>
          <MonoBold>tap to choose your resume</MonoBold>
          <Mono color={p.inkSoft} style={{ marginTop: 2 }}>text pdf · up to 5 mb · 6 pages</Mono>
        </Pressable>
      </Animated.View>

      <View style={{ gap: 6 }}>
        <Rule label="Private" text="Stored in your own locked folder. Replacing it deletes the old one." />
        <Rule label="Honest" text="We only reorder what's on it. We never add skills or experience." />
        <Rule label="Reading" text="Our own reader, no AI. Only when we draft a written answer does an outside AI see your resume’s contents, without your name, phone or email." />
      </View>
    </View>
  );
}

function Rule({ label, text }: { label: string; text: string }) {
  const p = usePaper();
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'baseline' }}>
      <MonoBold style={{ width: 64 }}>{label}</MonoBold>
      <Body size={14} color={p.inkSoft} style={{ flex: 1, lineHeight: 19 }}>{text}</Body>
    </View>
  );
}

/* ------------------------------------------------------------------ printing */

const STEPS = ['feeding the paper', 'reading the text', 'finding your sections', 'setting skills in type', 'pulling a proof'];

/** A sheet runs through the rollers and fills with lines of colour while the server parses. */
function Press({ file }: { file: string }) {
  const p = usePaper();
  const [step, setStep] = useState(0);
  const feed = useSharedValue(0);

  useEffect(() => {
    feed.value = withRepeat(withSequence(withTiming(1, { duration: 2200 }), withTiming(0, { duration: 0 })), -1);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 700);
    return () => clearInterval(t);
  }, [feed]);

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: -160 + feed.value * 200 }] }));

  return (
    <View style={styles.center}>
      <View style={styles.pressBox}>
        <View style={[styles.roller, { backgroundColor: p.ink }]} />
        <View style={{ height: 240, width: 220, overflow: 'hidden' }}>
          <Animated.View style={[styles.sheet, { backgroundColor: p.dark ? '#2A2722' : '#FFFDF7', borderColor: p.rule }, sheet]}>
            {Array.from({ length: 11 }, (_, i) => (
              <PrintLine key={i} i={i} feed={feed} />
            ))}
          </Animated.View>
        </View>
        <View style={[styles.roller, { backgroundColor: p.ink }]} />
      </View>
      <Display size={28} style={{ marginTop: 26, textAlign: 'center' }}>{STEPS[step]}…</Display>
      <Mono color={p.inkSoft} style={{ marginTop: 6 }} numberOfLines={1}>{file}</Mono>
    </View>
  );
}

function PrintLine({ i, feed }: { i: number; feed: SharedValue<number> }) {
  const color = ink[INK_ORDER[i % INK_ORDER.length]].bg;
  const width = [80, 55, 92, 70, 40, 88, 64, 76, 50, 84, 60][i];
  const s = useAnimatedStyle(() => {
    const show = Math.min(1, Math.max(0, (feed.value - i * 0.07) * 6));
    return { transform: [{ scaleX: show }], opacity: show };
  });
  return <Animated.View style={[{ height: i === 0 ? 16 : 8, width: `${width}%`, backgroundColor: color, borderRadius: 3, transformOrigin: 'left' }, s]} />;
}

/* ------------------------------------------------------------------ error */

function Jam({ message, onRetry }: { message: string; onRetry: () => void }) {
  const p = usePaper();
  return (
    <View style={[styles.center, { padding: 24, gap: 10 }]}>
      <Display size={46}>Paper jam.</Display>
      <Serif size={22} color={p.inkSoft} style={{ textAlign: 'center' }}>{message}</Serif>
      <View style={{ flexDirection: 'row', marginTop: 18, width: '100%', maxWidth: 420 }}>
        <InkButton label="Try another PDF" onPress={onRetry} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ proof sheet */

const YEARS = [2025, 2026, 2027, 2028, 2029, 2030];

function Proof({ resume, onReplace }: { resume: Resume; onReplace: () => void }) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const r = resume.parsed as ParsedResume;
  const [name, setName] = useState(r.name ?? '');
  const [year, setYear] = useState<number | null>(r.gradYear);
  const [skills, setSkills] = useState<string[]>(r.skills);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addSkill = () => {
    const s = draft.trim();
    if (s && !skills.some((x) => x.toLowerCase() === s.toLowerCase())) setSkills([...skills, s]);
    setDraft('');
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await confirmResume(resume, { name: name.trim() || null, gradYear: year, skills });
      success();
      setSaved(true);
      setTimeout(close, 1100);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 150, gap: 22 }} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.springify().damping(15)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Display size={58} style={{ letterSpacing: -2.5 }}>Proof.</Display>
            <View style={{ transform: [{ scale: 0.62 }], marginRight: -30, marginVertical: -30 }}>
              <Stamp label={resume.status === 'confirmed' ? 'OK' : 'CHECK'} color={resume.status === 'confirmed' ? ink.green.bg : ink.lilac.bg} tilt={10} />
            </View>
          </View>
          <Serif size={21} color={p.inkSoft}>
            Here’s what we read from {resume.file_name ?? 'your PDF'}. Fix anything off. We never add what isn’t there.
          </Serif>
          {isDemo && (
            <View style={[styles.note, { backgroundColor: alpha(ink.yellow.bg, 0.35), borderColor: ink.yellow.bg }]}>
              <MonoBold>demo mode</MonoBold>
              <Body size={14} style={{ lineHeight: 19 }}>
                There’s no server here, so this is a sample student’s proof. Connect Supabase to read your real PDF.
              </Body>
            </View>
          )}
          {r.warnings.map((w) => (
            <View key={w} style={[styles.note, { backgroundColor: alpha(ink.orange.bg, 0.16), borderColor: ink.orange.bg }]}>
              <MonoBold>heads up</MonoBold>
              <Body size={14} style={{ lineHeight: 19 }}>{w}</Body>
            </View>
          ))}
        </Animated.View>

        <Galley label="Name">
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            placeholderTextColor={alpha(p.ink, 0.3)}
            style={[styles.nameInput, { color: p.ink, borderColor: p.rule }]}
          />
          <View style={{ gap: 3, marginTop: 8 }}>
            {[r.email, r.phone, r.location].filter(Boolean).map((x) => (
              <Mono key={x} color={p.inkSoft} style={{ textTransform: 'none', letterSpacing: 0.4 }}>{x}</Mono>
            ))}
            {r.links.map((l) => (
              <Mono key={l.url} color={p.accent} style={{ textTransform: 'none', letterSpacing: 0.4 }}>
                {l.label} · {l.url.replace(/^https?:\/\//, '')}
              </Mono>
            ))}
          </View>
        </Galley>

        <Galley label="Class of" note={r.gradYear ? `read “${r.education.find((e) => e.gradYear === r.gradYear)?.dates ?? r.gradYear}”` : 'not found, pick one'}>
          <View style={styles.years}>
            {YEARS.map((y) => {
              const on = year === y;
              return (
                <Pressable key={y} onPress={() => (tick(), setYear(y))} style={[styles.year, { borderColor: p.ink, backgroundColor: on ? p.ink : 'transparent' }]}>
                  <Display size={22} color={on ? ink.yellow.bg : p.ink}>’{String(y).slice(-2)}</Display>
                </Pressable>
              );
            })}
          </View>
        </Galley>

        <Galley label="Education" empty={!r.education.length}>
          {r.education.map((e, i) => (
            <View key={i} style={{ gap: 2 }}>
              <Display size={20} style={{ letterSpacing: -0.4 }}>{e.school || 'School not found'}</Display>
              {e.degree && <Serif size={19}>{e.degree}</Serif>}
              <Mono color={p.inkSoft}>{[e.dates, e.gpa && `gpa ${e.gpa}`].filter(Boolean).join(' · ')}</Mono>
            </View>
          ))}
        </Galley>

        <Galley label="Experience" empty={!r.experience.length}>
          {r.experience.map((e, i) => (
            <View key={i} style={[styles.entry, { borderColor: p.rule }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                <Display size={19} style={{ flex: 1, letterSpacing: -0.4 }}>{e.company}</Display>
                <Mono color={p.inkSoft} style={{ fontSize: 9, marginTop: 4 }}>{e.dates}</Mono>
              </View>
              {e.title && <Serif size={18}>{e.title}</Serif>}
              {e.bullets[0] && (
                <Body size={14} color={p.inkSoft} numberOfLines={2} style={{ lineHeight: 19, marginTop: 4 }}>
                  {e.bullets[0]}
                </Body>
              )}
              <Mono color={p.inkSoft} style={{ fontSize: 9, marginTop: 4 }}>{e.bullets.length} bullet points</Mono>
            </View>
          ))}
        </Galley>

        <Galley label="Projects" empty={!r.projects.length}>
          {r.projects.map((pr, i) => (
            <View key={i} style={[styles.entry, { borderColor: p.rule }]}>
              <Display size={18} style={{ letterSpacing: -0.4 }}>{pr.name}</Display>
              {pr.stack.length > 0 && <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>{pr.stack.join(' · ')}</Mono>}
            </View>
          ))}
        </Galley>

        {(r.extras ?? []).map((x) => (
          <Galley key={x.section} label={x.title} note={`${x.items.length} kept as written`}>
            {x.items.slice(0, 6).map((it, i) => (
              <View key={i} style={[styles.entry, { borderColor: p.rule }]}>
                <Body size={14} color={p.inkSoft} numberOfLines={2} style={{ lineHeight: 19 }}>{it}</Body>
              </View>
            ))}
          </Galley>
        ))}

        <Galley label="Skills" note={`${skills.length} set · tap one to remove`}>
          <Animated.View layout={LinearTransition.springify().damping(16)} style={styles.chips}>
            {skills.map((s, i) => {
              const c = ink[INK_ORDER[i % INK_ORDER.length]];
              return (
                <Animated.View key={s} entering={ZoomIn.springify().damping(12)} exiting={ZoomOut.duration(140)} layout={LinearTransition.springify().damping(16)}>
                  <Pressable onPress={() => (tick(), setSkills(skills.filter((x) => x !== s)))} style={[styles.chip, { backgroundColor: c.bg }]}>
                    <Body size={14} color={c.on} style={{ fontFamily: font.displaySemi }}>{s}</Body>
                    <MonoBold color={c.on} style={{ fontSize: 10, opacity: 0.6 }}>✕</MonoBold>
                  </Pressable>
                </Animated.View>
              );
            })}
          </Animated.View>
          <View style={[styles.addRow, { borderColor: p.ink }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={addSkill}
              placeholder="add a skill that's on your resume"
              placeholderTextColor={alpha(p.ink, 0.35)}
              returnKeyType="done"
              style={[styles.addInput, { color: p.ink }]}
            />
            <Pressable onPress={addSkill} style={[styles.addBtn, { backgroundColor: p.ink }]}>
              <MonoBold color={p.paper}>+ add</MonoBold>
            </Pressable>
          </View>
        </Galley>

        {error && <MonoBold color={ink.pink.bg}>{error}</MonoBold>}
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: alpha(p.paper, 0.97), borderColor: p.rule, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <OutlineKey glyph="↻" label="New pdf" onPress={onReplace} />
        <InkButton label="Looks right" sub="saves to your profile" busy={saving} onPress={save} disabled={!skills.length} />
      </View>

      {saved && <SavedStamp />}
    </>
  );
}

function Galley({ label, note, empty, children }: { label: string; note?: string; empty?: boolean; children?: React.ReactNode }) {
  const p = usePaper();
  return (
    <Animated.View entering={FadeInDown.delay(80).springify().damping(16)} style={[styles.galley, { borderColor: p.ink }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
        <MonoBold>{label}</MonoBold>
        {note && <Mono color={p.inkSoft} style={{ fontSize: 9, textTransform: 'none' }}>{note}</Mono>}
      </View>
      {empty ? <Serif size={18} color={p.inkSoft}>Nothing found. That’s okay.</Serif> : children}
    </Animated.View>
  );
}

function SavedStamp() {
  const s = useSharedValue(2.6);
  const o = useSharedValue(0);
  useEffect(() => {
    s.value = withTiming(1, { duration: 200 });
    o.value = withTiming(1, { duration: 140 });
  }, [s, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: s.value }] }));
  const bg = useSharedValue(0);
  useEffect(() => {
    bg.value = withDelay(100, withTiming(1, { duration: 200 }));
  }, [bg]);
  const veil = useAnimatedStyle(() => ({ opacity: bg.value * 0.5 }));
  return (
    <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, veil]} />
      <Animated.View style={style}>
        <Stamp label="PROOFED" color={ink.green.bg} tilt={-12} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 6 },
  close: { width: 34, height: 34, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  slot: { borderWidth: 2.5, borderStyle: 'dashed', borderRadius: 26, paddingTop: 30, paddingBottom: 84, alignItems: 'center', gap: 6, overflow: 'hidden' },
  slotArt: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 60 },
  pressBox: { alignItems: 'center' },
  roller: { width: 260, height: 18, borderRadius: 9, zIndex: 2 },
  sheet: { position: 'absolute', left: 0, right: 0, top: 0, height: 300, borderWidth: 1, padding: 18, gap: 12 },
  note: { borderWidth: 2, borderRadius: 14, padding: 12, gap: 4, marginTop: 12 },
  galley: { borderTopWidth: 2, paddingTop: 10 },
  nameInput: { fontFamily: font.display, fontSize: 32, letterSpacing: -1, paddingVertical: 4, borderBottomWidth: 2 },
  years: { flexDirection: 'row', gap: 6 },
  year: { flex: 1, height: 52, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  entry: { paddingVertical: 10, borderBottomWidth: 1.5, borderStyle: 'dashed', gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 10, paddingVertical: 7, borderRadius: 99 },
  addRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderRadius: 14, marginTop: 14, paddingLeft: 12, overflow: 'hidden' },
  addInput: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 12 },
  addBtn: { paddingHorizontal: 14, alignSelf: 'stretch', justifyContent: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 10, flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 12, borderTopWidth: 1 },
});
