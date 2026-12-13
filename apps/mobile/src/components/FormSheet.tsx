import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ink, usePaper } from '../design/tokens';
import { Body, MonoBold } from '../design/type';
import type { FillMessage } from '../lib/guided';

export interface FormSheetProps {
  visible: boolean;
  url: string;
  /** Injected after the page loads: fills the form, never submits it. */
  script: string;
  company: string;
  onClose: () => void;
  onSubmitted: () => void;
}

/**
 * The company's real application form (Greenhouse, Lever or Ashby), inside the app, already filled in. The
 * student reviews it, ticks whatever is theirs to tick, and taps the form's own Submit. We notice the thank-you
 * page and log it.
 */
export function FormSheet({ visible, url, script, company, onClose, onSubmitted }: FormSheetProps) {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<FillMessage | null>(null);
  const [loading, setLoading] = useState(true);
  const done = useRef(false);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: FillMessage;
    try {
      m = JSON.parse(e.nativeEvent.data) as FillMessage;
    } catch {
      return;
    }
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
        : status?.type === 'filled'
          ? `Filled ${filled} field${filled === 1 ? '' : 's'}${missed ? ` · ${missed} for you` : ''}. Check it, tick the boxes that are yours, then tap Submit.`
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
