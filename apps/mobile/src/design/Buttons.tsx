import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { ink, usePaper } from './tokens';
import { Display, Mono } from './type';

/** The black "apply strip" button with the yellow arrow block. */
export function InkButton({
  label,
  sub,
  onPress,
  busy,
  disabled,
}: {
  label: string;
  sub?: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const p = usePaper();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: p.ink, opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
      ]}
    >
      <View>
        <Display size={22} color={p.paper} style={{ letterSpacing: -0.5 }}>
          {label}
        </Display>
        {sub && (
          <Mono color={p.paper} style={{ fontSize: 9, opacity: 0.6 }}>
            {sub}
          </Mono>
        )}
      </View>
      <View style={[styles.arrow, { backgroundColor: ink.yellow.bg }]}>
        {busy ? <ActivityIndicator color={ink.yellow.on} /> : <Display size={22} color={ink.yellow.on}>→</Display>}
      </View>
    </Pressable>
  );
}

/** Square outlined key: glyph over a mono label. */
export function OutlineKey({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  const p = usePaper();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.key, { borderColor: p.ink, backgroundColor: pressed ? p.paperDeep : 'transparent' }]}
    >
      <Display size={20}>{glyph}</Display>
      <Mono style={{ fontSize: 9, marginTop: -2 }}>{label}</Mono>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flex: 1,
    height: 62,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 8,
  },
  arrow: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  key: { width: 62, height: 62, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
