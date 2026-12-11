import { KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold } from '@expo-google-fonts/kantumruy-pro';
import { Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold, useFonts } from '@expo-google-fonts/poppins';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { ApiError } from '@/lib/api/client';
import { AuthProvider, useAuth } from '@/lib/auth/AuthProvider';
import { DialogHost } from '@/lib/dialog';
import { loadLang, useLang } from '@/lib/i18n';
import { useAppUpdates } from '@/lib/appUpdates';
import { refreshInterval } from '@/lib/live';
import { targetOf } from '@/lib/notices';
import { keys } from '@/lib/api/queries';
import { listenForPush, onPushReceived } from '@/lib/push';
import { useInviteScanAllowed } from '@/lib/scan';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const SCREEN_FOR: Record<string, string> = { leave: '/leave', overtime: '/overtime', notifications: '/notifications', team: '/team', attendance: '/', employees: '/hr/employees' };

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold,
    KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold,
  });
  const [langReady, setLangReady] = useState(false);
  useEffect(() => {
    loadLang().finally(() => setLangReady(true));
  }, []);
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchInterval: refreshInterval, retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2 } } }),
  );
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
    return () => subscription.remove();
  }, []);
  // In the browser demo, the HR web app and this app share data: refresh when it changes.
  useEffect(() => {
    const demo = (globalThis as { khattDemo?: { onChange: (fn: () => void) => () => void } }).khattDemo;
    return demo?.onChange(() => void client.invalidateQueries());
  }, [client]);
  // A notification just arrived: show it in the list and the unread count at once.
  useEffect(() => onPushReceived(() => void client.invalidateQueries({ queryKey: keys.notifications })), [client]);

  return (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator fontsReady={(fontsLoaded || fontError != null) && langReady} />
        <DialogHost />
      </AuthProvider>
    </QueryClientProvider>
  );
}

/** Signed out → sign-in, session locked → biometric unlock, signed in → the app. */
function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { status } = useAuth();
  // Changing the language re-mounts the screens so every label is re-rendered.
  const lang = useLang();
  const inviteScan = useInviteScanAllowed();
  useAppUpdates();
  const ready = fontsReady && status !== 'loading';

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  // Tapping a push notification opens the related screen.
  useEffect(() => {
    if (status !== 'signedIn') return;
    return listenForPush((data) => {
      // The notification in full when the server sent its id; otherwise the screen it is about.
      if (typeof data.notification_id === 'string' && data.notification_id) {
        router.push({ pathname: '/notification/[id]', params: { id: data.notification_id } });
        return;
      }
      const target = targetOf(data)?.to ?? SCREEN_FOR[String(data.screen)];
      if (target) router.push(target as never);
    });
  }, [status]);

  if (!ready) return null;

  return (
    <Stack key={lang} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas }, animation: 'fade' }}>
      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="forgot-password" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="verify-phone" options={{ animation: 'slide_from_right', gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'locked'}>
        <Stack.Screen name="unlock" />
      </Stack.Protected>
      {/* Entrance QR on check-in; invite QR on sign-in once asked for (see openInviteScan). */}
      <Stack.Protected guard={status === 'signedIn' || inviteScan}>
        <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      </Stack.Protected>
    </Stack>
  );
}
