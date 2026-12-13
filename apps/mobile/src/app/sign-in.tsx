import { Redirect } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { InkButton } from '../design/Buttons';
import { alpha, Motif } from '../design/Motif';
import { font, ink, usePaper } from '../design/tokens';
import { Misprint, Mono, MonoBold, Serif } from '../design/type';
import { useAuth } from '../lib/auth';
import { isDemo, supabase } from '../lib/supabase';

const MIN_CODE = 6;
const MAX_CODE = 10;

/** Passwordless sign-in: email → one-time code, on a poster. */
export default function SignIn() {
  const p = usePaper();
  const { session } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isDemo || session) return <Redirect href="/" />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      const { error } = await supabase!.auth.signInWithOtp({
        email: email.trim(),
        // The email is built around the code, but if a template still sends a link, it should come back to
        // this same web app (and port) instead of Supabase's default Site URL. Must be in Auth → Redirect URLs.
        options: Platform.OS === 'web' ? { emailRedirectTo: window.location.origin } : undefined,
      });
      if (error) throw error;
      setStep('code');
    });

  const verify = () =>
    run(async () => {
      const { error } = await supabase!.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
      if (error) throw error;
    });

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={[styles.art, { backgroundColor: ink.pink.bg }]}>
        <Motif kind="stripes" color={ink.yellow.bg} line={ink.blue.bg} seed={1} />
      </View>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
            {/* The tilt lives on an inner view: Reanimated's entering animation owns the outer one's transform. */}
            <Animated.View entering={FadeInUp.springify().damping(14)}>
              <View style={[styles.ticket, { backgroundColor: p.paper }]}>
                <MonoBold color={p.inkSoft}>swipe/apply · admit one</MonoBold>
                <Misprint size={56} color={p.ink} shadow={ink.pink.bg} offset={4}>
                  Stop applying.
                </Misprint>
                <Serif size={40} color={p.accent} style={{ marginTop: -4 }}>
                  Start swiping.
                </Serif>
                <Mono color={p.inkSoft} style={{ marginTop: 12, lineHeight: 17, textTransform: 'none', letterSpacing: 0.3 }}>
                  Internships and new-grad roles, one card at a time. Swipe right and we tailor your resume and ready your answers.
                </Mono>
              </View>
            </Animated.View>

            <Animated.View entering={FadeInDown.delay(150).springify().damping(15)} style={{ gap: 14 }}>
              <View style={[styles.field, { borderColor: p.ink }]}>
                <Mono color={p.inkSoft}>{step === 'email' ? 'your email' : `code sent to ${email}`}</Mono>
                {step === 'email' ? (
                  <TextInput
                    key="email"
                    style={[styles.input, { color: p.ink }]}
                    placeholder="you@college.ac.in"
                    placeholderTextColor={alpha(p.ink, 0.3)}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                    onSubmitEditing={sendCode}
                  />
                ) : (
                  <TextInput
                    key="code"
                    style={[styles.input, styles.code, { color: p.ink }]}
                    placeholder="00000000"
                    placeholderTextColor={alpha(p.ink, 0.25)}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    // Supabase codes are 6–10 digits depending on the project's "Email OTP length" (ours: 8).
                    // Digits only, so a pasted "1234 5678" still works.
                    maxLength={MAX_CODE}
                    value={code}
                    onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, MAX_CODE))}
                    onSubmitEditing={verify}
                    autoFocus
                  />
                )}
              </View>

              {error && <MonoBold color={ink.pink.bg}>{error}</MonoBold>}

              <View style={{ flexDirection: 'row' }}>
                <InkButton
                  label={step === 'email' ? 'Send my code' : 'Let me in'}
                  sub={step === 'email' ? 'no password, ever' : 'check your inbox'}
                  busy={busy}
                  disabled={step === 'email' ? !email.includes('@') : code.length < MIN_CODE}
                  onPress={step === 'email' ? sendCode : verify}
                />
              </View>

              {step === 'code' && (
                <Pressable onPress={() => setStep('email')} hitSlop={10}>
                  <Mono color={p.inkSoft} style={{ textAlign: 'center' }}>
                    ← different email
                  </Mono>
                </Pressable>
              )}
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  art: { position: 'absolute', top: 0, left: 0, right: 0, height: '46%', overflow: 'hidden' },
  wrap: { flexGrow: 1, justifyContent: 'flex-end', padding: 20, gap: 22, maxWidth: 520, width: '100%', alignSelf: 'center' },
  ticket: { borderRadius: 24, padding: 22, transform: [{ rotate: '-1.5deg' }] },
  field: { borderWidth: 2, borderRadius: 18, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  input: { fontFamily: font.displaySemi, fontSize: 22, paddingVertical: 8 },
  code: { fontFamily: font.monoBold, fontSize: 30, letterSpacing: 6 }, // fits 10 digits on a small phone
});
