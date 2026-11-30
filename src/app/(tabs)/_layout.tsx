import { Tabs } from 'expo-router/js-tabs';

import { FloatingTabBar } from '@/components/FloatingTabBar';
import { AttendanceProvider } from '@/lib/attendance/AttendanceProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';

export default function TabsLayout() {
  const { user, token } = useAuth();
  // Signing out clears the session before the router removes this group;
  // rendering nothing here keeps the screens from rendering without a user.
  if (!user || !token) return null;

  return (
    <AttendanceProvider>
      <Tabs
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.ink } }}>
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="history" options={{ title: 'History' }} />
        <Tabs.Screen name="check-in" options={{ title: 'Check in' }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      </Tabs>
    </AttendanceProvider>
  );
}
