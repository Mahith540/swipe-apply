import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ink, usePaper } from '../design/tokens';
import { Body, MonoBold } from '../design/type';
import type { PageField, PageMessage } from '../lib/guided';

export interface FormSheetProps {
  visible: boolean;
  url: string;
  /** Injected after the page loads: fills the form, never submits it. */
  script: string;
  company: string;
  onClose: () => void;
  onSubmitted: () => void;
  /**
   * Forms we can't read ahead of time (Kula, SmartRecruiters…): the page script sends the fields it finds once
   * the student reaches the form, and this returns the script that fills them (or null for nothing to fill).
   */
  onFields?: (fields: PageField[]) => Promise<string | null>;
}

type Status = Exclude<PageMessage, { type: 'questions' }> | { type: 'reading' };

/**
 * The company's real application form (Greenhouse, Lever or Ashby), inside the app, already filled in. The
 * student reviews it, ticks whatever is theirs to tick, and taps the form's own Submit. We notice the thank-you
 * page and log it.
 */
export function FormSheet({ visible, url, script, company, onClose, onSubmitted, onFields }: FormSheetProps) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const done = useRef(false);
  const web = useRef<InstanceType<typeof WebView>>(null);
  // One batch of fields at a time; if the form changes while we answer, the newest batch goes next.
  const working = useRef(false);
  const queued = useRef<PageField[] | null>(null);

  const answer = async (fields: PageField[]) => {
    if (!onFields) return;
    if (working.current) {
      queued.current = fields;
      return;
    }
    working.current = true;
    setStatus((s) => (s?.type === 'submitted' ? s : { type: 'reading' }));
    try {
      const fill = await onFields(fields);
      if (fill) web.current?.injectJavaScript(fill);
      else setStatus({ type: 'filled', filled: [], missed: [] });
    } catch (e) {
      setStatus({ type: 'error', message: (e as Error).message });
    } finally {
      working.current = false;
      const next = queued.current;
      queued.current = null;
      if (next) void answer(next);
    }
  };

  const onMessage = (e: WebViewMessageEvent) => {
    let m: PageMessage;
    try {
      m = JSON.parse(e.nativeEvent.data) as PageMessage;
    } catch {
      return;
    }
    if (m.type === 'questions') return void answer(m.fields);
    if (m.type === 'submitted') {
      if (done.current) return;
      done.current = true;
      onSubmitted();
    }
    setStatus(m);
  };

  const filled = status?.type === 'filled' ? status.filled.length : 0;
  const missed = status?.type === 'filled' ? status.missed.length : 0;
  const line =
    status?.type === 'submitted'
      ? 'Sent. We’ve logged it in your ledger.'
      : status?.type === 'error'
        ? status.message
        : status?.type === 'reading'
          ? 'Found the form. Writing your answers…'
          : status?.type === 'filled' && onFields && filled === 0 && missed === 0
            ? 'Nothing here we could fill for you. Fill it in, then tap Submit.'
            : status?.type === 'filled'
          ? `Filled ${filled} field${filled === 1 ? '' : 's'}${missed ? ` · ${missed} for you` : ''}. Check it, tick the boxes that are yours, then tap Submit.`
          : onFields
            ? 'Tap Apply on their page. When the form opens, we fill it in.'
            : 'Filling in your answers…';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: p.paper }}>
        <View style={[styles.bar, { borderColor: p.ink, paddingTop: Math.max(insets.top, 12) }]}>
          <View style={{ flex: 1 }}>
            <MonoBold>{company} · their form</MonoBold>
            <Animated.View key={status?.type ?? 'wait'} entering={FadeInDown.springify().damping(16)}>
              <Body size={14} color={status?.type === 'error' ? ink.pink.bg : p.inkSoft} style={{ lineHeight: 19, marginTop: 2 }}>{line}</Body>
            </Animated.View>
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={[styles.done, { backgroundColor: status?.type === 'submitted' ? ink.green.bg : p.ink }]}>
            <MonoBold color={status?.type === 'submitted' ? ink.green.on : p.paper}>{status?.type === 'submitted' ? 'done' : 'close'}</MonoBold>
          </Pressable>
        </View>
        <WebView
          ref={web}
          source={{ uri: url }}
          injectedJavaScript={script}
          onMessage={onMessage}
          onLoadEnd={() => setLoading(false)}
          originWhitelist={['https://*']}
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

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 2 },
  done: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 9 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
