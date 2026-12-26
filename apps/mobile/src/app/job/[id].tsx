import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Notice } from '../../components/Notice';
import { InkButton, OutlineKey } from '../../design/Buttons';
import { alpha, Motif } from '../../design/Motif';
import { ago, hash, ink, inkFor, LEVEL, motifFor, pay, ticketNo, usePaper } from '../../design/tokens';
import { Body, Display, Misprint, Mono, MonoBold, Serif } from '../../design/type';
import { fetchJob, recordSwipe } from '../../lib/api';
import { bus } from '../../lib/bus';
import { fitLabel, scoreJob, type Fit } from '../../lib/fit';
import { openLink } from '../../lib/links';
import { success } from '../../lib/haptics';
import { useSeeker } from '../../lib/useSeeker';
import type { Job } from '../../lib/types';
import { experienceLabel } from '../../../../../supabase/functions/_shared/experience.ts';

/** The full posting: poster header, then the copy set like an article. */
export default function JobDetails() {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seeker = useSeeker();

  useEffect(() => {
    fetchJob(id)
      .then(setJob)
      .catch(() => {
        setFailed(true);
        setJob(null);
      });
  }, [id]);

  if (job === undefined) return <View style={{ flex: 1, backgroundColor: p.paper }} />;
  if (job === null)
    return (
      <View style={[styles.gone, { backgroundColor: p.paper }]}>
        <Display size={34}>{failed ? 'Jammed.' : 'Pulled from the wall.'}</Display>
        <Serif size={20} color={p.inkSoft}>{failed ? 'Couldn’t load this posting. Check your connection and open it again.' : 'This posting isn’t up anymore.'}</Serif>
      </View>
    );

  const c = inkFor(job.company_name);
  const money = pay(job.salary_min, job.salary_max, job.salary_currency);
  const act = async (dir: 'left' | 'right') => {
    setBusy(true);
    setError(null);
    try {
      await recordSwipe(job, dir);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    if (dir === 'right') {
      success();
      bus.emit('ledger');
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const facts: [string, string][] = [
    ['Level', LEVEL[job.level]],
    ['Experience', experienceLabel(job.description)],
    ['Where', job.location ?? (job.remote ? 'Remote' : '—')],
    ['Pay', money ?? 'Not listed'],
    ['Class of', job.grad_years.length ? job.grad_years.join(' · ') : 'Any'],
    ['Posted', ago(job.posted_at) ?? '—'],
  ];

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }}>
        <View style={[styles.header, { backgroundColor: c.bg, paddingTop: insets.top + 14 }]}>
          <View style={StyleSheet.absoluteFill}>
            <Motif kind={motifFor(job.company_name)} color={c.partner} line={c.on} seed={hash(job.company_name)} />
          </View>
          <View style={styles.headerRow}>
            <MonoBold color={c.on}>Nº {ticketNo(job.id)}</MonoBold>
            <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: c.on }]}>
              <MonoBold color={c.bg} style={{ fontSize: 14 }}>✕</MonoBold>
            </Pressable>
          </View>
          <Animated.View entering={FadeInDown.springify().damping(15)}>
            <View style={[styles.titleCard, { backgroundColor: p.paper }]}>
              <Misprint size={44} color={p.ink} shadow={c.bg} offset={3} numberOfLines={2}>
                {job.company_name}
              </Misprint>
              <Serif size={28} color={p.ink} style={{ marginTop: 4 }}>
                {job.title}
              </Serif>
            </View>
          </Animated.View>
        </View>

        <Animated.View entering={FadeIn.delay(150)} style={styles.facts}>
          {facts.map(([k, v]) => (
            <View key={k} style={[styles.fact, { borderColor: p.rule }]}>
              <Mono color={p.inkSoft} style={{ fontSize: 10 }}>{k}</Mono>
              <Body size={16} style={{ fontFamily: 'BricolageGrotesque_600SemiBold' }} numberOfLines={2}>
                {v}
              </Body>
            </View>
          ))}
        </Animated.View>

        {seeker !== undefined && <WhyItFits fit={seeker ? scoreJob(job, seeker) : null} />}

        <View style={styles.copy}>
          <MonoBold color={p.inkSoft} style={{ marginBottom: 10 }}>the role</MonoBold>
          {(job.description ?? 'No description provided.').split(/\n{2,}/).map((para, i) => (
            <Body key={i} size={17} style={{ lineHeight: 27, marginBottom: 14 }}>
              {para}
            </Body>
          ))}
          {error && (
            <View style={{ marginBottom: 14 }}>
              <Notice text={error} action="ok" onAction={() => setError(null)} />
            </View>
          )}
          <Pressable onPress={() => openLink(job.apply_url)} style={[styles.source, { borderColor: p.ink }]}>
            <MonoBold>{job.ats === 'himalayas' ? 'posting on Himalayas ↗' : 'original posting ↗'}</MonoBold>
          </Pressable>
          {job.ats === 'himalayas' && (
            // Their terms: listings from their API say where they came from, with a link back.
            <Pressable onPress={() => openLink('https://himalayas.app')} hitSlop={8} style={{ marginTop: 10, alignSelf: 'flex-start' }}>
              <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>Remote job found via Himalayas (himalayas.app)</Mono>
            </Pressable>
          )}
        </View>
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: alpha(p.paper, 0.96), borderColor: p.rule, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <OutlineKey glyph="←" label="Pass" onPress={() => act('left')} />
        <InkButton label="Apply" sub="we prep · you send" busy={busy} onPress={() => act('right')} />
      </View>
    </View>
  );
}

/** The score, every reason, and the skills behind it. */
function WhyItFits({ fit }: { fit: Fit | null }) {
  const p = usePaper();
  if (!fit || fit.score == null) {
    return (
      <Pressable onPress={() => router.push('/resume')} style={[styles.why, styles.whyEmpty, { borderColor: p.ink }]}>
        <MonoBold>why it fits</MonoBold>
        <Serif size={20} color={p.inkSoft}>Add your resume and we’ll show how well you match, skill by skill.</Serif>
        <MonoBold color={p.accent}>add resume →</MonoBold>
      </Pressable>
    );
  }
  const color = fit.score >= 80 ? ink.green : fit.score >= 62 ? ink.blue : fit.score >= 45 ? ink.yellow : ink.pink;
  return (
    <Animated.View entering={FadeIn.delay(200)} style={[styles.why, { borderColor: p.ink }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={[styles.score, { backgroundColor: color.bg }]}>
          <Display size={44} color={color.on} style={{ letterSpacing: -2 }}>{fit.score}</Display>
          <MonoBold color={color.on} style={{ fontSize: 9, marginTop: -4 }}>% fit</MonoBold>
        </View>
        <View style={{ flex: 1 }}>
          <MonoBold color={p.inkSoft}>why it fits</MonoBold>
          <Display size={26} style={{ letterSpacing: -0.8 }}>{fitLabel(fit.score)}</Display>
        </View>
      </View>
      <View style={{ gap: 8, marginTop: 14 }}>
        {fit.reasons.map((r) => (
          <View key={r.text} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <MonoBold color={r.ok ? (p.dark ? ink.green.bg : '#0B7A47') : (p.dark ? ink.pink.bg : '#C0185E')} style={{ fontSize: 13, lineHeight: 20 }}>
              {r.ok ? '✓' : '✕'}
            </MonoBold>
            <Body size={16} style={{ flex: 1, lineHeight: 21 }}>{r.text}</Body>
          </View>
        ))}
      </View>
      {fit.matched.length + fit.missing.length + fit.bonus.length > 0 && (
        <View style={styles.skillRows}>
          <SkillRow label="you have" skills={fit.matched} kind="have" />
          <SkillRow label="not listed" skills={fit.missing} kind="missing" />
          <SkillRow label="bonus" skills={fit.bonus} kind="bonus" />
        </View>
      )}
      <Mono color={p.inkSoft} style={{ marginTop: 12, textTransform: 'none', letterSpacing: 0.2 }}>
        Based on skills you proofed vs. skills this posting names. “Not listed” means it isn’t on your resume, so we won’t claim it.
      </Mono>
    </Animated.View>
  );
}

function SkillRow({ label, skills, kind }: { label: string; skills: string[]; kind: 'have' | 'missing' | 'bonus' }) {
  const p = usePaper();
  if (!skills.length) return null;
  const bg = kind === 'have' ? ink.green : kind === 'bonus' ? ink.yellow : null;
  return (
    <View style={{ gap: 6 }}>
      <Mono color={p.inkSoft} style={{ fontSize: 9 }}>{label}</Mono>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {skills.map((s) => (
          <View key={s} style={[styles.skill, bg ? { backgroundColor: bg.bg } : { borderWidth: 1.5, borderColor: p.ink, borderStyle: 'dashed' }]}>
            <Body size={13} color={bg ? bg.on : p.ink} style={{ fontFamily: 'BricolageGrotesque_600SemiBold' }}>{s}</Body>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gone: { flex: 1, padding: 28, justifyContent: 'center', gap: 8 },
  header: { paddingHorizontal: 18, paddingBottom: 22, overflow: 'hidden', minHeight: 300, justifyContent: 'space-between' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { width: 34, height: 34, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  titleCard: { borderRadius: 20, padding: 18, marginTop: 90, transform: [{ rotate: '-1deg' }] },
  facts: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 18, marginTop: 18 },
  fact: { width: '50%', paddingVertical: 10, paddingRight: 10, borderBottomWidth: 1.5, borderStyle: 'dashed' },
  copy: { paddingHorizontal: 18, paddingTop: 26, maxWidth: 680 },
  why: { marginHorizontal: 18, marginTop: 22, borderWidth: 2, borderRadius: 20, padding: 16 },
  whyEmpty: { borderStyle: 'dashed', gap: 6 },
  score: { width: 84, height: 84, borderRadius: 20, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }] },
  skillRows: { gap: 10, marginTop: 14, paddingTop: 12, borderTopWidth: 1.5, borderStyle: 'dashed' },
  skill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  source: { alignSelf: 'flex-start', borderWidth: 2, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 10, marginTop: 6 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 10, flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 12, borderTopWidth: 1 },
});
