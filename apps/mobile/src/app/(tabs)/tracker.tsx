import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Animated, { FadeInDown, FadeInRight } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { Notice } from "../../components/Notice";
import { TAB_BAR_SPACE } from "../../components/TabBar";
import { ink, inkFor, usePaper } from "../../design/tokens";
import { Display, Mono, MonoBold, Serif } from "../../design/type";
import { fetchApplications } from "../../lib/api";
import type { Application, AppStatus } from "../../lib/types";

// Until auto-submit exists, every right swipe waits for the student to send it (guided apply).
const STAGES: {
  key: string;
  label: string;
  color: string;
  statuses: AppStatus[];
}[] = [
  {
    key: "you",
    label: "To send",
    color: ink.yellow.bg,
    statuses: ["queued", "needs_user", "failed"],
  },
  {
    key: "press",
    label: "On the press",
    color: ink.blue.bg,
    statuses: ["tailoring", "ready", "submitting"],
  },
  {
    key: "sent",
    label: "Sent",
    color: ink.green.bg,
    statuses: ["applied", "viewed"],
  },
  {
    key: "talk",
    label: "Talking",
    color: ink.lilac.bg,
    statuses: ["interview", "offer"],
  },
  {
    key: "closed",
    label: "Closed",
    color: ink.pink.bg,
    statuses: ["rejected"],
  },
];
const stageOf = (s: AppStatus) => STAGES.find((g) => g.statuses.includes(s))!;

const STATUS: Record<AppStatus, string> = {
  queued: "send it",
  tailoring: "tailoring",
  ready: "ready",
  submitting: "sending",
  applied: "sent",
  needs_user: "your turn",
  viewed: "seen",
  interview: "interview",
  offer: "offer!",
  rejected: "no",
  failed: "jammed",
};

const day = (iso: string) =>
  new Date(iso)
    .toLocaleDateString("en-IN", { month: "short", day: "2-digit" })
    .toUpperCase();

/** Ledger: every application as a receipt line, with the pipeline as one printed bar. */
export default function Ledger() {
  const p = usePaper();
  const [apps, setApps] = useState<Application[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setApps(await fetchApplications());
      setFailed(false);
    } catch {
      setFailed(true); // keep showing what we had
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const counts = useMemo(
    () =>
      STAGES.map((s) => ({
        ...s,
        n: apps.filter((a) => s.statuses.includes(a.status)).length,
      })),
    [apps],
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.paper }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{
          padding: 18,
          paddingBottom: TAB_BAR_SPACE + 40,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={load}
            tintColor={p.ink}
          />
        }
      >
        <MonoBold color={p.inkSoft}>the ledger</MonoBold>
        <View style={styles.hero}>
          <Display size={124} style={{ letterSpacing: -7 }}>
            {String(apps.length).padStart(2, "0")}
          </Display>
          <Serif
            size={24}
            color={p.inkSoft}
            style={{ flex: 1, marginLeft: 10, marginBottom: 18 }}
          >
            {apps.length === 1 ? "application" : "applications"} on the books
          </Serif>
        </View>

        {failed && (
          <View style={{ marginBottom: 18 }}>
            <Notice
              text="Couldn’t load your ledger. Check your connection."
              action="retry"
              onAction={load}
            />
          </View>
        )}

        {/* pipeline bar */}
        <View style={[styles.bar, { borderColor: p.ink }]}>
          {apps.length === 0 ? (
            <View style={{ flex: 1 }} />
          ) : (
            counts
              .filter((c) => c.n > 0)
              .map((c) => (
                <View
                  key={c.key}
                  style={{ flex: c.n, backgroundColor: c.color }}
                />
              ))
          )}
        </View>
        <View style={styles.legend}>
          {counts.map((c) => (
            <View key={c.key} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: c.color }]} />
              <Mono color={c.n ? p.ink : p.inkSoft}>
                {c.label} {c.n}
              </Mono>
            </View>
          ))}
        </View>

        {apps.length === 0 ? (
          <View style={[styles.empty, { borderColor: p.rule }]}>
            <Display size={64} color={ink.green.bg}>
              →
            </Display>
            <MonoBold>swipe right and it lands here</MonoBold>
          </View>
        ) : (
          <View style={{ marginTop: 26 }}>
            {apps.map((a, i) => (
              <Row key={a.id} a={a} i={i} />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ a, i }: { a: Application; i: number }) {
  const p = usePaper();
  const c = inkFor(a.job.company_name);
  const stage = stageOf(a.status);
  return (
    <Animated.View
      entering={FadeInDown.delay(i * 50)
        .springify()
        .damping(16)}
    >
      <Pressable
        onPress={() =>
          router.push({ pathname: "/apply/[id]", params: { id: a.id } })
        }
        accessibilityRole="button"
        accessibilityLabel={`${a.job.company_name}, ${a.job.title}: ${STATUS[a.status]}`}
        style={({ pressed }) => [
          styles.row,
          { borderColor: p.rule, opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <View style={[styles.tile, { backgroundColor: c.bg }]}>
          <Display size={24} color={c.on}>
            {a.job.company_name.slice(0, 1)}
          </Display>
        </View>
        <View style={{ flex: 1 }}>
          <Display size={19} numberOfLines={1} style={{ letterSpacing: -0.4 }}>
            {a.job.company_name}
          </Display>
          <Serif size={17} color={p.inkSoft} numberOfLines={1}>
            {a.job.title}
          </Serif>
          <Mono color={p.inkSoft} style={{ marginTop: 3, fontSize: 9 }}>
            {day(a.created_at)} · {a.method ?? "guided"}
          </Mono>
        </View>
        <Animated.View entering={FadeInRight.delay(i * 50 + 200)}>
          <View
            style={[
              styles.status,
              {
                borderColor: stage.color,
                transform: [{ rotate: i % 2 ? "3deg" : "-4deg" }],
              },
            ]}
          >
            <MonoBold
              color={p.dark ? stage.color : p.ink}
              style={{ fontSize: 10 }}
            >
              {STATUS[a.status]}
            </MonoBold>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "flex-end", marginTop: -6 },
  bar: {
    flexDirection: "row",
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    overflow: "hidden",
    gap: 2,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 14,
    rowGap: 6,
    marginTop: 12,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 1.5,
    borderStyle: "dashed",
  },
  tile: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  status: {
    borderWidth: 2,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  empty: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderRadius: 22,
    paddingVertical: 50,
    alignItems: "center",
    gap: 6,
    marginTop: 26,
  },
});
