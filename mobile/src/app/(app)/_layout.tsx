import { Stack } from 'expo-router';

import { AttendanceProvider } from '@/lib/attendance/AttendanceProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';

/** Signed-in area: the tab screens plus the full-screen check-in above them. */
export default function AppLayout() {
  const { user, token } = useAuth();
  // Signing out clears the session before the router removes this group;
  // rendering nothing here keeps the screens from rendering without a user.
  if (!user || !token) return null;

  return (
    <AttendanceProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ink } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="check-in" options={{ animation: 'slide_from_bottom', gestureEnabled: true }} />
      </Stack>
    </AttendanceProvider>
  );
}
