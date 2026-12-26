import { Redirect, Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { TabBar } from '../../components/TabBar';
import { usePaper } from '../../design/tokens';
import { MonoBold } from '../../design/type';
import { fetchProfile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { isDemo } from '../../lib/supabase';

export default function TabsLayout() {
  const p = usePaper();
  const { session, loading } = useAuth();
  const signedIn = isDemo || !!session;
  // Kept with the account it is about: someone else signing in on this phone starts from "don't know".
  const me = session?.user.id ?? 'demo';
  const [checked, setChecked] = useState<{ id: string; onboarded: boolean } | null>(null);
  const onboarded = checked?.id === me ? checked.onboarded : null;

  // First run: send people through setup before the deck.
  useEffect(() => {
    if (!signedIn) return;
    fetchProfile()
      .then((pr) => setChecked({ id: me, onboarded: !!pr.onboarded_at }))
      .catch(() => setChecked({ id: me, onboarded: true })); // never lock anyone out because a check failed
  }, [signedIn, me]);

  if (loading || (signedIn && onboarded === null)) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: p.paper }}>
        <MonoBold>warming up the press…</MonoBold>
      </View>
    );
  }
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (onboarded === false) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: p.paper } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="saved" />
      <Tabs.Screen name="tracker" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
