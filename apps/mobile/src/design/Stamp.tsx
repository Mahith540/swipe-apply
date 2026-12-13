import { StyleSheet, View } from 'react-native';
import { Mono, MonoBold } from './type';

const today = () =>
  new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: '2-digit' }).toUpperCase();

/** Round rubber stamp, slammed onto the poster when you commit a swipe. */
export function Stamp({ label, color, tilt = -14 }: { label: string; color: string; tilt?: number }) {
  return (
    <View style={[styles.outer, { borderColor: color, transform: [{ rotate: `${tilt}deg` }] }]}>
      <View style={[styles.inner, { borderColor: color }]}>
        <Mono color={color} style={{ fontSize: 9 }}>
          ★ swipe/apply ★
        </Mono>
        <MonoBold color={color} style={{ fontSize: 22, lineHeight: 26, letterSpacing: 2 }}>
          {label}
        </MonoBold>
        <Mono color={color} style={{ fontSize: 9 }}>
          {today()}
        </Mono>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: 150,
    height: 150,
    borderRadius: 999,
    borderWidth: 4,
    padding: 5,
  },
  inner: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
});
