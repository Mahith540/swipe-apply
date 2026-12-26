import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { font, ink, usePaper } from '../../design/tokens';
import { Body, Display, Mono, MonoBold } from '../../design/type';

/** One numbered step of the apply page. */
export function Step({ n, title, line, children }: { n: number; title: string; line: string; children: ReactNode }) {
  const p = usePaper();
  return (
    <Animated.View entering={FadeInDown.delay(80 + n * 70).springify().damping(16)} style={styles.step}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 12 }}>
        <View style={[styles.num, { backgroundColor: p.ink }]}>
          <Display size={20} color={p.paper}>{n}</Display>
        </View>
        <View style={{ flex: 1 }}>
          <Display size={24} style={{ letterSpacing: -0.7 }}>{title}</Display>
          <Body size={14} color={p.inkSoft} style={{ lineHeight: 19, marginTop: 2 }}>{line}</Body>
        </View>
      </View>
      {children}
    </Animated.View>
  );
}

export function SkillChips({ label, skills, kind }: { label: string; skills: string[]; kind: 'have' | 'missing' }) {
  const p = usePaper();
  if (!skills.length) return null;
  return (
    <View style={{ gap: 6, marginBottom: 10 }}>
      <Mono color={p.inkSoft} style={{ fontSize: 9 }}>{label}</Mono>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {skills.map((s) => (
          <View key={s} style={[styles.chip, kind === 'have' ? { backgroundColor: ink.green.bg } : { borderWidth: 1.5, borderColor: p.ink, borderStyle: 'dashed' }]}>
            <Body size={13} color={kind === 'have' ? ink.green.on : p.ink} style={{ fontFamily: font.monoBold }}>{s}</Body>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Choice({ label, color, busy, onPress }: { label: string; color?: string; busy?: boolean; onPress: () => void }) {
  const p = usePaper();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.choice, { borderColor: p.ink, backgroundColor: color ?? 'transparent', opacity: busy ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <MonoBold color={color ? '#111' : p.ink}>{busy ? '…' : label}</MonoBold>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  step: { paddingHorizontal: 18, paddingTop: 26, maxWidth: 680, width: '100%', alignSelf: 'center' },
  num: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  choice: { borderWidth: 2, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 10 },
});
