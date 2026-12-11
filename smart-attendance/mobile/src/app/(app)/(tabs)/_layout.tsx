import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import type { IconName } from '@/components/ui/kit';
import { HR_PERMISSIONS, useNotifications } from '@/lib/api/queries';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

const ICONS: Record<string, [IconName, IconName]> = {
  index: ['home-outline', 'home'],
  manage: ['briefcase-outline', 'briefcase'],
  notifications: ['notifications-outline', 'notifications'],
  history: ['time-outline', 'time'],
  profile: ['person-outline', 'person'],
};

type BarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: { title?: string } }>;
  emitter: { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean } };
  navigateToTab: (key: string) => void;
};

function TabBar({ state, descriptors, emitter, navigateToTab }: BarProps) {
  const insets = useSafeAreaInsets();
  const unread = useNotifications().data?.unread ?? 0;
  // The Manage tab is for admins and supervisors only.
  const isHr = useAuth().can(...HR_PERMISSIONS);
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, i) => {
        if (route.name === 'manage' && !isHr) return null;
        const focused = state.index === i;
        const [idle, active] = ICONS[route.name] ?? ['ellipse-outline', 'ellipse'];
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            onPress={() => {
              const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !e.defaultPrevented) navigateToTab(route.key);
            }}
            style={styles.item}>
            <View style={[styles.dot, { opacity: focused ? 1 : 0 }]} />
            <View>
              <Ionicons name={focused ? active : idle} size={22} color={focused ? colors.primary : colors.textSubtle} />
              {route.name === 'notifications' && unread > 0 && (
                <View style={styles.badge}><AppText color="#fff" weight="semibold" style={{ fontSize: 9, lineHeight: 12 }}>{unread > 9 ? '9+' : unread}</AppText></View>
              )}
            </View>
            <AppText variant="caption" color={focused ? colors.primary : colors.textSubtle} weight={focused ? 'medium' : 'regular'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.label}>
              {descriptors[route.key].options.title}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...(props as unknown as BarProps)} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.canvas } }}>
      <Tabs.Screen name="index" options={{ title: tr('Home') }} />
      <Tabs.Screen name="manage" options={{ title: tr('Manage') }} />
      <Tabs.Screen name="notifications" options={{ title: tr('Notifications') }} />
      <Tabs.Screen name="history" options={{ title: tr('My Report') }} />
      <Tabs.Screen name="profile" options={{ title: tr('Profile') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 6 },
  item: { flex: 1, alignItems: 'center', gap: 3 },
  label: { width: '100%', paddingHorizontal: 2, textAlign: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.primary, marginBottom: 2 },
  badge: { position: 'absolute', top: -4, right: -8, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 1.5, borderColor: '#fff' },
});
