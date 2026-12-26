import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Notice } from '../../components/Notice';
import { TAB_BAR_SPACE } from '../../components/TabBar';
import { Poster } from '../../design/Poster';
import { hash, ink, usePaper } from '../../design/tokens';
import { Display, Mono, MonoBold, Serif } from '../../design/type';
import { fetchSaved, recordSwipe } from '../../lib/api';
import { bus } from '../../lib/bus';
import { success } from '../../lib/haptics';
import { useFits, useSeeker } from '../../lib/useSeeker';
import type { Job } from '../../lib/types';

/** Pinboard: saved posters tacked to the wall, slightly crooked. */
export default function Pinned() {
  const p = usePaper();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fits = useFits(jobs, useSeeker());

  const load = useCallback(() => {
    fetchSaved()
      .then((js) => {
        setJobs(js);
        setError(null);
      })
      .catch(() => setError('Couldn’t load your pinned jobs.'));
  }, []);

  useFocusEffect(load);

  const act = async (job: Job, dir: 'right' | 'left') => {
    setJobs((js) => js.filter((j) => j.id !== job.id));
    try {
      await recordSwipe(job, dir);
    } catch (e) {
      setJobs((js) => [job, ...js]);
      setError((e as Error).message);
      return;
    }
    setError(null);
    if (dir === 'right') {
      success();
      bus.emit('ledger');
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: TAB_BAR_SPACE + 40 }}>
        <View style={styles.head}>
          <Display size={46}>Pinned</Display>
          <Display size={46} color={ink.yellow.bg} style={{ marginLeft: 8 }}>
            {String(jobs.length).padStart(2, '0')}
          </Display>
        </View>
        <Serif size={20} color={p.inkSoft} style={{ marginBottom: 22 }}>
          Swiped up, not forgotten.
        </Serif>

        {error && (
          <View style={{ marginBottom: 18 }}>
            <Notice text={error} action="retry" onAction={load} />
          </View>
        )}
        {jobs.length === 0 ? (
          <View style={[styles.empty, { borderColor: p.rule }]}>
            <Display size={64} color={ink.yellow.bg}>↑</Display>
            <MonoBold>flick a card up to pin it here</MonoBold>
          </View>
        ) : (
          <View style={styles.grid}>
            {jobs.map((job, i) => {
              const tilt = ((hash(job.id) % 5) - 2) * 1.1;
              return (
                <Animated.View
                  key={job.id}
                  entering={FadeInDown.delay(i * 70).springify().damping(14)}
                  exiting={FadeOut.duration(160)}
                  layout={LinearTransition.springify()}
                  style={styles.cell}
                >
                  <View style={{ transform: [{ rotate: `${tilt}deg` }] }}>
                  <Pressable onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })}>
                    <Poster job={job} compact fit={fits.get(job.id)} />
                  </Pressable>
                  <View style={[styles.pin, { backgroundColor: ink.pink.bg, borderColor: p.ink }]} />
                  <View style={styles.actions}>
                    <Pressable onPress={() => act(job, 'left')} hitSlop={8}>
                      <Mono color={p.inkSoft}>unpin</Mono>
                    </Pressable>
                    <Pressable onPress={() => act(job, 'right')} hitSlop={8} style={[styles.apply, { backgroundColor: p.ink }]}>
                      <MonoBold color={p.paper}>apply →</MonoBold>
                    </Pressable>
                  </View>
                  </View>
                </Animated.View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 26 },
  cell: { width: '47.5%' },
  pin: {
    position: 'absolute',
    top: -7,
    alignSelf: 'center',
    width: 16,
    height: 16,
    borderRadius: 99,
    borderWidth: 2,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 1, height: 3 },
  },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingHorizontal: 2 },
  apply: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99 },
  empty: { borderWidth: 2, borderStyle: 'dashed', borderRadius: 22, paddingVertical: 50, alignItems: 'center', gap: 6 },
});
