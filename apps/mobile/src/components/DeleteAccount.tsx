import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { alpha } from '../design/Motif';
import { font, ink, usePaper } from '../design/tokens';
import { Body, Mono, MonoBold } from '../design/type';
import { deleteAccount } from '../lib/api';

/** Delete everything, for good. Asks them to type the word, because nothing can bring it back. */
export function DeleteAccount() {
  const p = usePaper();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = word.trim().toLowerCase() === 'delete' && !busy;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(); // signing out takes them back to the first screen
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (!open)
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center' }}>
        <Mono color={p.inkSoft} style={{ textDecorationLine: 'underline' }}>delete my account</Mono>
      </Pressable>
    );

  return (
    <View style={[styles.box, { borderColor: ink.pink.bg }]}>
      <Body size={16}>
        This deletes your resume, answers, drafts, saved jobs and applications, and your sign-in. It can’t be undone. Applications you already sent to companies stay with them.
      </Body>
      <TextInput
        value={word}
        onChangeText={setWord}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="type “delete” to confirm"
        placeholderTextColor={alpha(p.ink, 0.4)}
        accessibilityLabel="Type delete to confirm"
        style={[styles.input, { color: p.ink, borderColor: p.ink }]}
      />
      {error && <Body size={14}>{error}</Body>}
      <View style={styles.row}>
        <Pressable
          onPress={() => {
            setOpen(false);
            setWord('');
          }}
          disabled={busy}
          hitSlop={8}
          accessibilityRole="button"
        >
          <MonoBold>keep it</MonoBold>
        </Pressable>
        <Pressable onPress={go} disabled={!ready} accessibilityRole="button" accessibilityState={{ disabled: !ready }} style={[styles.go, { backgroundColor: ink.pink.bg, opacity: ready || busy ? 1 : 0.35 }]}>
          {busy ? <ActivityIndicator color={ink.pink.on} /> : <MonoBold color={ink.pink.on}>delete everything</MonoBold>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 2, borderRadius: 20, padding: 16, gap: 12 },
  input: { fontFamily: font.body, fontSize: 16, borderWidth: 2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  go: { borderRadius: 99, paddingHorizontal: 16, paddingVertical: 11 },
});
