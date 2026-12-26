import { Pressable, StyleSheet } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { ink, usePaper } from '../design/tokens';
import { Body, MonoBold } from '../design/type';

/** Something went wrong and the student should know: one line, and what they can do about it. */
export function Notice({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  const p = usePaper();
  return (
    <Animated.View entering={FadeInDown.springify().damping(16)} exiting={FadeOut.duration(150)} accessibilityRole="alert" style={[styles.box, { borderColor: ink.pink.bg, backgroundColor: p.paper }]}>
      <Body size={14} style={{ flex: 1, lineHeight: 19 }}>{text}</Body>
      <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
        <MonoBold>{action}</MonoBold>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
});
