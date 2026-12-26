import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ink, usePaper } from '../design/tokens';
import { Body, MonoBold } from '../design/type';
import { onlyAt, PAGE_SCAN_SCRIPT, pageHost, readPageMessage, type PageField, type PageMessage } from '../lib/guided';

export interface FormSheetProps {
  visible: boolean;
  url: string;
  company: string;
  /** Whether this page may get the student's details without asking them (see fillGuard.ts). */
  trusted: (pageUrl: string) => boolean;
  /**
   * Fills a form we read ahead of time. It carries their answers and resume, so it goes into trusted pages only,
   * and is never handed to the web view to run on whatever loads.
   */
  fill?: string;
  /**
   * Forms we can't read ahead of time (Kula, SmartRecruiters…): the page script sends the fields it finds once
   * the student reaches the form, and this returns the script that fills them (or null for nothing to fill).
   */
  onFields?: (fields: PageField[]) => Promise<string | null>;
  onClose: () => void;
  onSubmitted: () => void;
}

type Status = Exclude<PageMessage, { type: 'questions' }> | { type: 'reading' } | { type: 'elsewhere'; host: string };

/**
 * The company's real application form, inside the app, already filled in. The student reviews it, ticks whatever
 * is theirs to tick, and taps the form's own Submit. We notice the thank-you page and log it.
 */
export function FormSheet({ visible, url, company, trusted, fill, onFields, onClose, onSubmitted }: FormSheetProps) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  /** A form on a site we don't know: its fields wait here until the student says yes. */
  const [ask, setAsk] = useState<{ host: string; fields: PageField[] } | null>(null);
  const done = useRef(false);
  const web = useRef<InstanceType<typeof WebView>>(null);
  /** Where the browser really is, as the browser says (never as the page says). */
  const at = useRef<string>(url);
  const allowed = useRef(new Set<string>());
  // One batch of fields at a time; if the form changes while we answer, the newest batch goes next.
  const working = useRef(false);
  const queued = useRef<{ host: string; fields: PageField[] } | null>(null);

  const answer = async (host: string, fields: PageField[]) => {
    if (!onFields) return;
    if (working.current) {
      queued.current = { host, fields };
      return;
    }
    working.current = true;
    setStatus((s) => (s?.type === 'submitted' ? s : { type: 'reading' }));
    try {
      const script = await onFields(fields);
      if (pageHost(at.current) !== host) setStatus(null); // they've moved on to another site
      else if (script) web.current?.injectJavaScript(onlyAt(host, script));
      else setStatus({ type: 'filled', filled: [], missed: [] });
    } catch (e) {
      setStatus({ type: 'error', message: (e as Error).message });
    }
    working.current = false;
    const next = queued.current;
    queued.current = null;
    if (next) void answer(next.host, next.fields);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    const m = readPageMessage(e.nativeEvent.data);
    if (!m) return;
    if (m.type === 'questions') {
      const host = pageHost(e.nativeEvent.url);
      if (!host || !onFields) return;
      if (trusted(e.nativeEvent.url) || allowed.current.has(host)) void answer(host, m.fields);
      else setAsk({ host, fields: m.fields });
      return;
    }
    if (m.type === 'submitted') {
      if (done.current) return;
      done.current = true;
      onSubmitted();
    }
    setStatus(m);
  };

  const onLoaded = (pageUrl: string) => {
    setLoading(false);
    at.current = pageUrl;
    const host = pageHost(pageUrl);
    if (!fill || !host) return;
    if (trusted(pageUrl)) web.current?.injectJavaScript(onlyAt(host, fill));
    else setStatus((s) => (s?.type === 'submitted' ? s : { type: 'elsewhere', host }));
  };

  const moved = (pageUrl: string) => {
    at.current = pageUrl;
    const host = pageHost(pageUrl);
    setAsk((a) => (a && a.host !== host ? null : a));
  };

  const allow = () => {
    if (!ask) return;
    allowed.current.add(ask.host);
    setAsk(null);
    void answer(ask.host, ask.fields);
  };

  const filled = status?.type === 'filled' ? status.filled.length : 0;
  const missed = status?.type === 'filled' ? status.missed.length : 0;
  const line = ask
    ? `This form is on ${ask.host}. Fill it with your details and resume?`
    : statusLine(status, { filled, missed, page: !!onFields });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: p.paper }}>
        <View style={[styles.bar, { borderColor: p.ink, paddingTop: Math.max(insets.top, 12) }]}>
          <View style={{ flex: 1 }}>
            <MonoBold>{company} · their form</MonoBold>
            <Animated.View key={ask ? 'ask' : (status?.type ?? 'wait')} entering={FadeInDown.springify().damping(16)}>
              <Body size={14} color={status?.type === 'error' ? ink.pink.bg : p.inkSoft} style={{ lineHeight: 19, marginTop: 2 }}>{line}</Body>
            </Animated.View>
            {ask && (
              <Pressable onPress={allow} accessibilityRole="button" style={[styles.fillIt, { backgroundColor: ink.yellow.bg }]}>
                <MonoBold color={ink.yellow.on}>yes, fill it in</MonoBold>
              </Pressable>
            )}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the form" hitSlop={10} style={[styles.done, { backgroundColor: status?.type === 'submitted' ? ink.green.bg : p.ink }]}>
            <MonoBold color={status?.type === 'submitted' ? ink.green.on : p.paper}>{status?.type === 'submitted' ? 'done' : 'close'}</MonoBold>
          </Pressable>
        </View>
        <WebView
          ref={web}
          source={{ uri: url }}
          injectedJavaScript={onFields ? PAGE_SCAN_SCRIPT : undefined}
          onMessage={onMessage}
          onLoadEnd={(e) => onLoaded(e.nativeEvent.url)}
          onNavigationStateChange={(e) => moved(e.url)}
          // Everything reaches our own check below. With a narrower list the library hands any other link
          // (tel:, intent:, another app's scheme) to the phone to open, so a page could launch apps.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={(r) => !!pageHost(r.url) || r.url.startsWith('about:') || r.isTopFrame === false}
          mixedContentMode="never"
          allowFileAccess={false}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          setSupportMultipleWindows={false}
          style={{ flex: 1 }}
        />
        {loading && (
          <View style={styles.loading} pointerEvents="none">
            <ActivityIndicator color={p.ink} />
          </View>
        )}
      </View>
    </Modal>
  );
}

function statusLine(status: Status | null, { filled, missed, page }: { filled: number; missed: number; page: boolean }): string {
  switch (status?.type) {
    case 'submitted':
      return 'Sent. We’ve logged it in your ledger.';
    case 'error':
      return status.message;
    case 'reading':
      return 'Found the form. Writing your answers…';
    case 'elsewhere':
      return `This page is on ${status.host}, so we haven’t filled anything in. Your answers are ready to copy on the last screen.`;
    case 'filled':
      if (page && !filled && !missed) return 'Nothing here we could fill for you. Fill it in, then tap Submit.';
      return `Filled ${filled} field${filled === 1 ? '' : 's'}${missed ? ` · ${missed} for you` : ''}. Check it, tick the boxes that are yours, then tap Submit.`;
    default:
      return page ? 'Tap Apply on their page. When the form opens, we fill it in.' : 'Filling in your answers…';
  }
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 2 },
  fillIt: { alignSelf: 'flex-start', borderRadius: 99, paddingHorizontal: 14, paddingVertical: 9, marginTop: 8 },
  done: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 9 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
