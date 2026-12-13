import { useImperativeHandle, useRef, type Ref } from 'react';
import { Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Poster } from '../design/Poster';
import { Stamp } from '../design/Stamp';
import { inkFor } from '../design/tokens';
import { bus } from '../lib/bus';
import { soft, thud, tick } from '../lib/haptics';
import type { Fit } from '../lib/fit';
import type { Job, SwipeDir } from '../lib/types';

export interface SwipeCardHandle {
  /** Returns false if this card is already leaving (the caller can queue the tap). */
  swipe: (dir: SwipeDir) => boolean;
}

interface Props {
  job: Job;
  fit?: Fit;
  facts?: [string, string][];
  /** Shared with the deck: live drag offsets (drive the backdrop words + tint). */
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  /** Shared with the deck: 0 → 1 as this card leaves; the pile rises with it. */
  lift: SharedValue<number>;
  onSwiped: (job: Job, dir: SwipeDir) => void;
  onPress: (job: Job) => void;
  ref?: Ref<SwipeCardHandle>;
}

const THRESH_X = 0.26;
const THRESH_UP = 130;
const FLING = 850;
const DIR = { left: -1, right: 1, up: 2 } as const;

export function SwipeCard({ job, fit, facts, dragX, dragY, lift, onSwiped, onPress, ref }: Props) {
  const { width, height } = useWindowDimensions();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const spin = useSharedValue(0);
  const scale = useSharedValue(1);
  const slam = useSharedValue(0); // stamp hit, 0 → 1
  const slamDir = useSharedValue(0); // which stamp
  const armed = useSharedValue(0); // past threshold? (for the haptic tick)
  const committed = useSharedValue(0);
  const busy = useRef(false);
  const stampInk = inkFor(job.company_name).partner;

  const markBusy = () => {
    busy.current = true;
  };

  const finish = (dir: SwipeDir) => {
    if (dir === 'right') bus.emit('ledger');
    if (dir === 'up') bus.emit('pinned');
    onSwiped(job, dir);
  };

  const commit = (dir: SwipeDir) => {
    'worklet';
    const done = () => {
      'worklet';
      scheduleOnRN(finish, dir);
    };
    committed.value = 1;
    scheduleOnRN(markBusy);
    slamDir.value = DIR[dir];
    dragX.value = withTiming(0, { duration: 380 });
    dragY.value = withTiming(0, { duration: 380 });
    lift.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });

    if (dir === 'right') {
      // Stamp it, hold a beat, then post it down into the Ledger tab.
      slam.value = withTiming(1, { duration: 170, easing: Easing.in(Easing.quad) });
      scheduleOnRN(thud);
      const post = { duration: 380, easing: Easing.in(Easing.cubic) };
      x.value = withDelay(330, withTiming(width * 0.12, post));
      y.value = withDelay(330, withTiming(height * 0.62, post));
      spin.value = withDelay(330, withTiming(18, post));
      scale.value = withDelay(330, withTiming(0.06, post, done));
    } else if (dir === 'left') {
      // Dropped: falls off the table with a little gravity and a twist.
      slam.value = withTiming(1, { duration: 140 });
      const fall = { duration: 480, easing: Easing.in(Easing.quad) };
      x.value = withTiming(x.value - width * 0.55, fall);
      y.value = withTiming(height * 1.05, fall, done);
      spin.value = withTiming(-38, fall);
      scheduleOnRN(soft);
    } else {
      // Pinned for later: lifts up and away.
      slam.value = withTiming(1, { duration: 140 });
      const away = { duration: 340, easing: Easing.in(Easing.back(1.6)) };
      y.value = withTiming(-height, away, done);
      scale.value = withTiming(0.85, away);
      scheduleOnRN(soft);
    }
  };

  useImperativeHandle(ref, () => ({
    swipe: (dir) => {
      if (busy.current) return false;
      busy.current = true;
      // Nudge first so button presses read as the same motion as a drag.
      x.value = withTiming(dir === 'right' ? 40 : dir === 'left' ? -40 : 0, { duration: 90 });
      y.value = withTiming(dir === 'up' ? -40 : 0, { duration: 90 }, () => commit(dir));
      return true;
    },
  }));

  const pan = usePanGesture({
    onBegin: () => {
      'worklet';
      scale.value = withSpring(1.03, { damping: 15 });
    },
    onUpdate: (e) => {
      'worklet';
      x.value = e.translationX;
      y.value = e.translationY;
      dragX.value = e.translationX;
      dragY.value = e.translationY;
      lift.value = Math.min(1, Math.max(Math.abs(e.translationX) / (width * THRESH_X), -e.translationY / THRESH_UP, 0)) * 0.5;
      const past = Math.abs(e.translationX) > width * THRESH_X || e.translationY < -THRESH_UP ? 1 : 0;
      if (past !== armed.value) {
        armed.value = past;
        scheduleOnRN(tick);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationX > width * THRESH_X || e.velocityX > FLING) commit('right');
      else if (e.translationX < -width * THRESH_X || e.velocityX < -FLING) commit('left');
      else if (e.translationY < -THRESH_UP) commit('up');
      else {
        x.value = withSpring(0, { damping: 14, stiffness: 160 });
        y.value = withSpring(0, { damping: 14, stiffness: 160 });
        dragX.value = withSpring(0);
        dragY.value = withSpring(0);
        lift.value = withTiming(0);
      }
    },
    onFinalize: () => {
      'worklet';
      if (!committed.value) scale.value = withSpring(1);
    },
  });

  const card = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1000 },
      { translateX: x.value },
      { translateY: y.value },
      { rotateY: `${interpolate(x.value, [-width, width], [16, -16], Extrapolation.CLAMP)}deg` },
      { rotateZ: `${interpolate(x.value, [-width, width], [-11, 11]) + spin.value}deg` },
      { scale: scale.value },
    ],
  }));

  // Drag previews the stamp faintly; committing slams it down from 2.4×.
  const useStamp = (d: number) =>
    useAnimatedStyle(() => {
      const preview =
        d === 2
          ? interpolate(-y.value, [30, THRESH_UP], [0, 0.35], Extrapolation.CLAMP)
          : interpolate(d * x.value, [20, width * THRESH_X], [0, 0.35], Extrapolation.CLAMP);
      const hit = slamDir.value === d ? slam.value : 0;
      return {
        opacity: Math.max(preview, hit),
        transform: [{ scale: hit > 0 ? interpolate(hit, [0, 1], [2.4, 1]) : 1 }],
      };
    });
  const sRight = useStamp(1);
  const sLeft = useStamp(-1);
  const sUp = useStamp(2);

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[StyleSheet.absoluteFill, card]}>
        <Pressable style={{ flex: 1 }} onPress={() => onPress(job)} accessibilityHint="Opens the full posting">
          <Poster job={job} fit={fit} live facts={facts} />
        </Pressable>
        <Animated.View pointerEvents="none" style={[styles.stamp, sRight]}>
          <Stamp label="APPLIED" color={stampInk} tilt={-14} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.stamp, sLeft]}>
          <Stamp label="PASSED" color={stampInk} tilt={12} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.stamp, sUp]}>
          <Stamp label="PINNED" color={stampInk} tilt={-4} />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stamp: { position: 'absolute', top: '36%', alignSelf: 'center' },
});
