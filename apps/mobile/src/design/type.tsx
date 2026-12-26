import { Text, View, type TextProps, type TextStyle } from 'react-native';
import { font, usePaper } from './tokens';

type P = TextProps & { color?: string; size?: number; style?: TextStyle | TextStyle[] };

const make = (family: string, base: TextStyle) =>
  function Type({ color, size, style, ...rest }: P) {
    const p = usePaper();
    return (
      <Text
        {...rest}
        style={[
          { fontFamily: family, color: color ?? p.ink },
          base,
          size != null && { fontSize: size, lineHeight: size * (base.lineHeight! / base.fontSize!) },
          style as TextStyle,
        ]}
      />
    );
  };

export const Display = make(font.display, { fontSize: 40, lineHeight: 38, letterSpacing: -1.2 });
export const Serif = make(font.serifItalic, { fontSize: 24, lineHeight: 26 });
export const Body = make(font.body, { fontSize: 16, lineHeight: 23 });
export const Mono = make(font.mono, { fontSize: 11, lineHeight: 14, letterSpacing: 1.2, textTransform: 'uppercase' });
export const MonoBold = make(font.monoBold, { fontSize: 11, lineHeight: 14, letterSpacing: 1.2, textTransform: 'uppercase' });

/**
 * Riso misregistration: the same words printed twice, the second drum
 * landing a few points off. Used for the big headlines only.
 */
export function Misprint({
  children,
  size,
  color,
  shadow,
  offset = 3,
  numberOfLines,
  style,
}: {
  children: string;
  size: number;
  color: string;
  shadow: string;
  offset?: number;
  numberOfLines?: number;
  style?: TextStyle;
}) {
  return (
    <View>
      <Display
        size={size}
        color={shadow}
        numberOfLines={numberOfLines}
        style={[{ position: 'absolute', left: offset, top: offset * 0.6 }, style ?? {}]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {children}
      </Display>
      <Display size={size} color={color} numberOfLines={numberOfLines} style={style}>
        {children}
      </Display>
    </View>
  );
}
