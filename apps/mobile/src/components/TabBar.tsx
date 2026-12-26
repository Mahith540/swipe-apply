import type { BottomTabBarProps } from 'expo-router/tabs';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha } from '../design/Motif';
import { ink, usePaper } from '../design/tokens';
import { MonoBold } from '../design/type';
import { bus, type BusEvent } from '../lib/bus';
import { tick } from '../lib/haptics';

/** Vertical room screens leave for the floating bar (excluding the bottom inset, which the bar adds). */
export const TAB_BAR_SPACE = 84;

const LABELS: Record<string, string> = { index: 'Deck', saved: 'Pinned', tracker: 'Ledger', profile: 'You' };
const EVENT_TAB: Record<BusEvent, string> = { ledger: 'tracker', pinned: 'saved' };

/** Floating ink pill; a yellow marker slides to the active tab; tabs bump when a card lands in them. */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const [slots, setSlots] = useState<{ x: number; w: number }[]>([]);
  const [unseen, setUnseen] = useState<Record<string, number>>({});
  const mx = useSharedValue(0);
  const mw = useSharedValue(0);

  const active = state.routes[state.index].name;

  useEffect(() => {
    const s = slots[state.index];
    if (!s) return;
    if (mw.value === 0) {
      mx.value = s.x;
      mw.value = s.w;
    } else {
      mx.value = withSpring(s.x, { damping: 16, stiffness: 180 });
      mw.value = withSpring(s.w, { damping: 16, stiffness: 180 });
    }
  }, [state.index, slots, mx, mw]);

  // Opening a tab clears its count (state adjusted while rendering, so the old number never flashes).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    setUnseen((u) => (u[active] ? { ...u, [active]: 0 } : u));
  }

  useEffect(
    () =>
      bus.on((e) => {
        const tab = EVENT_TAB[e];
        setUnseen((u) => (tab === active ? u : { ...u, [tab]: (u[tab] ?? 0) + 1 }));
      }),
    [active],
  );

  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: mx.value }], width: mw.value }));

  const onLayout = (i: number) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setSlots((s) => {
      const next = [...s];
      next[i] = { x, w: width };
      return next;
    });
  };

  return (
    <View style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) }]} pointerEvents="box-none">
      <View style={[styles.bar, { backgroundColor: p.dark ? '#000' : p.ink }]}>
        <Animated.View style={[styles.marker, marker]} />
        {state.routes.map((route, i) => (
          <Tab
            key={route.key}
            label={LABELS[route.name] ?? route.name}
            focused={state.index === i}
            count={unseen[route.name] ?? 0}
            onLayout={onLayout(i)}
            onPress={() => {
              if (state.index !== i) {
                tick();
                navigateToTab(route.key);
              }
            }}
            paper={p.dark ? p.ink : p.paper}
          />
        ))}
      </View>
    </View>
  );
}

function Tab(props: { label: string; focused: boolean; count: number; paper: string; onPress: () => void; onLayout: (e: LayoutChangeEvent) => void }) {
  const bump = useSharedValue(1);
  useEffect(() => {
    if (props.count > 0) bump.value = withSequence(withTiming(1.28, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 220 }));
  }, [props.count, bump]);
  const s = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: props.focused }}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      onLayout={props.onLayout}
      style={styles.tab}
    >
      <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 5 }, s]}>
        <MonoBold color={props.focused ? ink.yellow.on : alpha(props.paper, 0.62)} style={{ fontSize: 11 }}>
          {props.label}
        </MonoBold>
        {props.count > 0 && !props.focused && (
          <View style={styles.badge}>
            <MonoBold color={ink.pink.on} style={{ fontSize: 9, lineHeight: 11, letterSpacing: 0 }}>
              {props.count}
            </MonoBold>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    borderRadius: 99,
    padding: 6,
    width: '92%',
    maxWidth: 420,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  marker: { position: 'absolute', top: 6, bottom: 6, left: 0, borderRadius: 99, backgroundColor: ink.yellow.bg },
  tab: { flex: 1, height: 46, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: ink.pink.bg, alignItems: 'center', justifyContent: 'center' },
});
