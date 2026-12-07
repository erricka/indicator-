import { Stack } from 'expo-router';

import { useAuth } from '@/lib/auth/AuthProvider';
import { useNoticeAlerts } from '@/lib/useNoticeAlerts';
import { colors } from '@/theme';

/** Signed-in area: the tabs, the full-screen check-in map, and request screens. */
export default function AppLayout() {
  const { user } = useAuth();
  useNoticeAlerts(user?.id);
  if (!user) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="check-in" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="notification/[id]" />
    </Stack>
  );
}
