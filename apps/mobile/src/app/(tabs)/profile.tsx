import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DeleteAccount } from '../../components/DeleteAccount';
import { Notice } from '../../components/Notice';
import { TAB_BAR_SPACE } from '../../components/TabBar';
import { alpha, Motif } from '../../design/Motif';
import { font, ink, usePaper } from '../../design/tokens';
import { Body, Display, Mono, MonoBold, Serif } from '../../design/type';
import { fetchProfile, updateProfile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { streamLabel } from '../../lib/fit';
import { tick } from '../../lib/haptics';
import { fetchResume, type Resume } from '../../lib/resume';
import { isDemo, supabase } from '../../lib/supabase';
import type { JobLevel, Profile } from '../../lib/types';

const YEARS = [2026, 2027, 2028, 2029];

/** "You": a press pass, then the settings printed as a form. */
export default function You() {
  const p = usePaper();
  const { session } = useAuth();
  const [me, setMe] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [resume, setResume] = useState<Resume | null | undefined>(undefined);

  // Refetch on focus: confirming a resume proof updates name, class year and skills.
  const load = useCallback(() => {
    fetchProfile()
      .then((x) => {
        setMe(x);
        setName(x.full_name ?? '');
        setError(null);
      })
      .catch(() => setError('Couldn’t load your details. Check your connection.'));
    fetchResume()
      .then(setResume)
      .catch(() => setResume(null));
  }, []);
  useFocusEffect(load);

  if (!me)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: p.paper, padding: 18 }} edges={['top']}>
        {error && <Notice text={error} action="retry" onAction={load} />}
      </SafeAreaView>
    );

  const save = (patch: Partial<Profile>) => {
    tick();
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, me[k as keyof Profile]])) as Partial<Profile>;
    setMe((m) => m && { ...m, ...patch });
    setError(null);
    updateProfile(patch).catch(() => {
      // Show what is really saved, not what they tapped.
      setMe((m) => m && { ...m, ...before });
      if ('full_name' in before) setName(before.full_name ?? '');
      setError('That change didn’t save. Check your connection and try again.');
    });
  };
  const toggleLevel = (l: JobLevel) => {
    const has = me.job_levels.includes(l);
    const next = has ? me.job_levels.filter((x) => x !== l) : [...me.job_levels, l];
    if (next.length) save({ job_levels: next });
  };

  const initials = (name || session?.user.email || 'You')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: TAB_BAR_SPACE + 40, gap: 26 }} keyboardShouldPersistTaps="handled">
        {error && <Notice text={error} action="retry" onAction={load} />}
        {/* press pass */}
        <View style={[styles.pass, { backgroundColor: ink.blue.bg }]}>
          <View style={styles.passArt}>
            <Motif kind="sun" color={ink.yellow.bg} line={ink.blue.on} seed={2} />
          </View>
          <View style={styles.passTop}>
            <MonoBold color={ink.blue.on}>press pass</MonoBold>
            <Mono color={ink.blue.on}>{isDemo ? 'demo' : 'Nº ' + me.id.slice(0, 6).toUpperCase()}</Mono>
          </View>
          <View style={[styles.avatar, { backgroundColor: ink.yellow.bg }]}>
            <Display size={34} color={ink.yellow.on}>{initials}</Display>
          </View>
          <TextInput
            value={name}
            onChangeText={setName}
            onBlur={() => (name.trim() || null) !== me.full_name && save({ full_name: name.trim() || null })}
            maxLength={120}
            placeholder="Your name"
            placeholderTextColor={alpha(ink.blue.on, 0.5)}
            style={[styles.nameInput, { color: ink.blue.on, fontFamily: font.display }]}
          />
          <Mono color={ink.blue.on} style={{ opacity: 0.8 }}>
            {isDemo ? 'not signed in · demo mode' : session?.user.email}
          </Mono>
          <View style={[styles.passRule, { borderColor: alpha(ink.blue.on, 0.4) }]} />
          <View style={styles.passTop}>
            <Mono color={ink.blue.on}>class of</Mono>
            <Display size={30} color={ink.blue.on}>
              ’{String(me.grad_year ?? '—').slice(-2)}
            </Display>
          </View>
        </View>

        {/* class year */}
        <Section title="Graduating" note="We only show roles open to your class.">
          <View style={styles.years}>
            {YEARS.map((y) => {
              const on = me.grad_year === y;
              return (
                <Pressable key={y} onPress={() => save({ grad_year: y })} style={[styles.year, { borderColor: p.ink, backgroundColor: on ? p.ink : 'transparent' }]}>
                  <Display size={30} color={on ? ink.yellow.bg : p.ink}>
                    ’{String(y).slice(-2)}
                  </Display>
                </Pressable>
              );
            })}
          </View>
        </Section>

        {/* filters */}
        <Section title="Print me" note="What lands in your pile.">
          <Toggle label="Internships" on={me.job_levels.includes('internship')} onPress={() => toggleLevel('internship')} color={ink.pink.bg} />
          <Toggle label="New-grad roles" on={me.job_levels.includes('new_grad')} onPress={() => toggleLevel('new_grad')} color={ink.green.bg} />
          <Toggle label="Remote is fine" on={me.remote_ok} onPress={() => save({ remote_ok: !me.remote_ok })} color={ink.lilac.bg} />
        </Section>

        {/* resume */}
        <Section title="Resume" note="Your source of truth. We tailor from it and never invent anything.">
          <ResumeCard resume={resume} skills={me.skills} />
        </Section>

        <Pressable
          onPress={() => router.push({ pathname: '/onboarding', params: { redo: '1' } })}
          style={({ pressed }) => [styles.setup, { borderColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
        >
          <View style={{ flex: 1 }}>
            <Display size={22} style={{ letterSpacing: -0.5 }}>Edit setup</Display>
            <Serif size={17} color={p.inkSoft}>
              {[me.streams?.length ? me.streams.map(streamLabel).join(', ') : 'All streams', me.locations?.length ? me.locations.join(', ') : 'Anywhere', me.work_countries?.length ? `can work in ${me.work_countries.join(', ')}` : 'work countries not set'].join(' · ')}
            </Serif>
          </View>
          <Display size={24}>→</Display>
        </Pressable>

        {!isDemo && (
          <Pressable onPress={() => supabase!.auth.signOut()} style={[styles.out, { borderColor: ink.pink.bg }]}>
            <MonoBold color={p.dark ? ink.pink.bg : p.ink}>sign out</MonoBold>
          </Pressable>
        )}
        {!isDemo && <DeleteAccount />}
      </ScrollView>
    </SafeAreaView>
  );
}

function ResumeCard({ resume, skills }: { resume: Resume | null | undefined; skills: string[] }) {
  const p = usePaper();
  if (resume === undefined) return <View style={{ height: 120 }} />;
  const open = () => router.push('/resume');

  if (!resume) {
    return (
      <Pressable onPress={open} style={({ pressed }) => [styles.drop, { borderColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
        <Display size={40} color={ink.orange.bg}>PDF</Display>
        <MonoBold>tap to add your resume</MonoBold>
        <Body color={p.inkSoft} style={{ textAlign: 'center' }}>Takes about ten seconds. You check everything we read.</Body>
      </Pressable>
    );
  }

  const confirmed = resume.status === 'confirmed';
  const label = confirmed ? 'proofed' : resume.status === 'failed' ? 'jammed' : 'check proof';
  const color = confirmed ? ink.green.bg : resume.status === 'failed' ? ink.pink.bg : ink.yellow.bg;
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.resumeCard, { borderColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={[styles.pdfTile, { backgroundColor: ink.orange.bg }]}>
        <Display size={18} color={ink.orange.on}>PDF</Display>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Display size={18} numberOfLines={1} style={{ letterSpacing: -0.4 }}>{resume.file_name ?? 'Resume'}</Display>
        <Serif size={17} color={p.inkSoft}>
          {confirmed ? `${skills.length} skills on your profile` : resume.error ?? 'Tap to check what we read'}
        </Serif>
      </View>
      <View style={[styles.badge, { borderColor: color, transform: [{ rotate: '-5deg' }] }]}>
        <MonoBold color={p.dark ? color : p.ink} style={{ fontSize: 9 }}>{label}</MonoBold>
      </View>
    </Pressable>
  );
}

function Section({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  const p = usePaper();
  return (
    <View style={{ gap: 12 }}>
      <View>
        <Display size={28}>{title}</Display>
        <Serif size={18} color={p.inkSoft}>{note}</Serif>
      </View>
      {children}
    </View>
  );
}

/** Chunky print-style switch: a knob that slides across an ink track. */
function Toggle({ label, on, onPress, color }: { label: string; on: boolean; onPress: () => void; color: string }) {
  const p = usePaper();
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(on ? 26 : 0, { damping: 14, stiffness: 220 }) }] }));
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} aria-checked={on} onPress={onPress} style={[styles.toggleRow, { borderColor: p.rule }]}>
      <Body size={18} style={{ fontFamily: font.displaySemi }}>{label}</Body>
      <View style={[styles.track, { borderColor: p.ink, backgroundColor: on ? color : 'transparent' }]}>
        <Animated.View style={[styles.knob, { backgroundColor: p.ink }, knob]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pass: { borderRadius: 24, padding: 20, overflow: 'hidden', gap: 6 },
  passArt: { position: 'absolute', top: 0, right: 0, width: 200, height: 200, opacity: 0.95 },
  passTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  avatar: { width: 76, height: 76, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginTop: 34, transform: [{ rotate: '-4deg' }] },
  nameInput: { fontSize: 34, letterSpacing: -1, paddingVertical: 4, marginTop: 10 },
  passRule: { borderTopWidth: 2, borderStyle: 'dashed', marginVertical: 10 },
  years: { flexDirection: 'row', gap: 10 },
  year: { flex: 1, height: 70, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1.5, borderStyle: 'dashed' },
  track: { width: 60, height: 34, borderRadius: 99, borderWidth: 2, padding: 3 },
  knob: { width: 24, height: 24, borderRadius: 99 },
  setup: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 20, padding: 16 },
  resumeCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 2, borderRadius: 20, padding: 14 },
  pdfTile: { width: 52, height: 64, borderRadius: 8, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-3deg' }] },
  badge: { borderWidth: 2, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 },
  drop: { borderWidth: 2, borderStyle: 'dashed', borderRadius: 20, padding: 26, alignItems: 'center', gap: 4 },
  out: { borderWidth: 2, borderRadius: 99, padding: 14, alignItems: 'center' },
});
