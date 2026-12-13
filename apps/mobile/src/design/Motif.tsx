import { StyleSheet, View } from 'react-native';
import type { Motif as MotifKind } from './tokens';

export function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * The poster's "print": a flat geometric composition in the partner ink,
 * drawn with plain Views so it costs nothing on any platform.
 */
export function Motif({ kind, color, line, seed }: { kind: MotifKind; color: string; line: string; seed: number }) {
  const flip = seed % 2 === 0;
  const side = flip ? { right: -40 } : { left: -40 };

  switch (kind) {
    case 'sun':
      return (
        <View style={StyleSheet.absoluteFill}>
          <View style={[styles.circle, { width: 230, height: 230, top: -50, backgroundColor: color, ...side }]} />
          <View style={[styles.circle, { width: 300, height: 300, top: -85, borderWidth: 2, borderColor: line, ...(flip ? { right: -75 } : { left: -75 }) }]} />
          <View style={[styles.circle, { width: 34, height: 34, bottom: 18, backgroundColor: line, ...(flip ? { left: 24 } : { right: 24 }) }]} />
        </View>
      );
    case 'stripes':
      return (
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
          <View style={{ position: 'absolute', top: -60, left: -60, right: -60, bottom: -60, transform: [{ rotate: flip ? '-24deg' : '24deg' }], gap: 15 }}>
            {Array.from({ length: 14 }, (_, i) => (
              <View key={i} style={{ height: 15, backgroundColor: i % 4 === 3 ? line : color, marginLeft: (i * 37) % 120 }} />
            ))}
          </View>
        </View>
      );
    case 'dots':
      return (
        <View style={[StyleSheet.absoluteFill, styles.dotGrid]}>
          {Array.from({ length: 60 }, (_, i) => {
            const big = (i * 7 + seed) % 11 === 0;
            return (
              <View
                key={i}
                style={{
                  width: big ? 22 : 12,
                  height: big ? 22 : 12,
                  margin: big ? 3 : 8,
                  borderRadius: 99,
                  backgroundColor: big ? line : color,
                }}
              />
            );
          })}
        </View>
      );
    case 'arches':
      return (
        <View style={StyleSheet.absoluteFill}>
          {[260, 200, 140, 80].map((d, i) => (
            <View
              key={d}
              style={[
                styles.circle,
                {
                  width: d,
                  height: d,
                  bottom: -d / 2,
                  borderWidth: 16,
                  borderColor: i === 1 ? line : color,
                  ...(flip ? { right: 30 - d / 2 + 130 - d / 2 } : { left: 30 - d / 2 + 130 - d / 2 }),
                },
              ]}
            />
          ))}
        </View>
      );
    case 'blocks':
      return (
        <View style={[StyleSheet.absoluteFill, { flexDirection: flip ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 18 }]}>
          {[0.45, 0.8, 0.6, 1, 0.35].map((h, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: `${h * 100}%`,
                backgroundColor: i === 3 ? line : color,
                borderTopLeftRadius: i % 2 ? 0 : 99,
                borderTopRightRadius: i % 2 ? 99 : 0,
              }}
            />
          ))}
        </View>
      );
  }
}

const styles = StyleSheet.create({
  circle: { position: 'absolute', borderRadius: 999 },
  dotGrid: { flexDirection: 'row', flexWrap: 'wrap', padding: 10, overflow: 'hidden' },
});
