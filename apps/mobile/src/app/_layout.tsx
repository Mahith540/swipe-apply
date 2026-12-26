import {
  BricolageGrotesque_400Regular,
  BricolageGrotesque_500Medium,
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif';
import { SpaceMono_400Regular, SpaceMono_700Bold } from '@expo-google-fonts/space-mono';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { usePaper } from '../design/tokens';
import { Display, MonoBold, Serif } from '../design/type';
import { AuthProvider } from '../lib/auth';

SplashScreen.preventAutoHideAsync().catch(() => {});

/** A screen that crashes shows this instead of closing the app. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const p = usePaper();
  useEffect(() => {
    console.error('screen crashed', error);
  }, [error]);
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 12, padding: 28, backgroundColor: p.paper }}>
      <Display size={46}>Paper jam.</Display>
      <Serif size={22} color={p.inkSoft}>That screen hit a problem. Your resume and applications are safe.</Serif>
      <Pressable onPress={retry} accessibilityRole="button" style={{ alignSelf: 'flex-start', backgroundColor: p.ink, borderRadius: 99, paddingHorizontal: 20, paddingVertical: 12, marginTop: 8 }}>
        <MonoBold color={p.paper}>try again ↻</MonoBold>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const p = usePaper();
  const [loaded, error] = useFonts({
    BricolageGrotesque_400Regular,
    BricolageGrotesque_500Medium,
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_800ExtraBold,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    SpaceMono_400Regular,
    SpaceMono_700Bold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => {});
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: p.paper }}>
      <AuthProvider>
        <StatusBar style={p.dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.paper } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="sign-in" options={{ animation: 'fade' }} />
          <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="job/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="resume" options={{ presentation: 'modal' }} />
          <Stack.Screen name="apply/[id]" options={{ presentation: 'modal' }} />
        </Stack>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
