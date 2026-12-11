import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AllowAlertsCard, TestAlertLink } from '@/components/AllowAlertsCard';
import { AppText } from '@/components/ui/AppText';
import { Card, Empty, Screen, TONE } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { keys, useAction, useNotifications } from '@/lib/api/queries';
import type { Notice } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { look } from '@/lib/notices';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

export default function NotificationsScreen() {
  const q = useNotifications();
  const readAll = useAction(() => api('/notifications/read-all', { method: 'POST' }), [keys.notifications]);
  // Opens the notification in full (which marks it read).
  const open = (n: Notice) => router.push({ pathname: '/notification/[id]', params: { id: n.id } });
  const unread = q.data?.unread ?? 0;
  return (
    <Screen
      title={tr('Notifications')}
      tabBar
      right={unread > 0 ? <Pressable onPress={() => readAll.mutate(undefined)} hitSlop={8}><AppText variant="label" weight="semibold" color={colors.primary}>{tr('Read all')}</AppText></Pressable> : undefined}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}>
      <AllowAlertsCard />
      <TestAlertLink />
      {q.data?.data.length === 0 && <Empty icon="notifications-off-outline" title={tr('No notifications yet')} body={tr('Leave decisions, reminders and company announcements appear here.')} />}
      <View style={{ gap: 10, marginTop: 4 }}>
        {q.data?.data.map((n) => {
          const l = look(n.kind);
          return (
            <Card key={n.id} onPress={() => open(n)} style={[styles.row, !n.read && { borderColor: colors.primary, backgroundColor: '#FAFCFF' }]}>
              <View style={[styles.icon, { backgroundColor: TONE[l.tone].bg }]}><Ionicons name={l.icon} size={20} color={TONE[l.tone].fg} /></View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <AppText weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{tr(n.data.title)}</AppText>
                  <AppText variant="caption" muted>{fmt.ago(n.created_at)}</AppText>
                </View>
                <AppText variant="label" muted weight="regular" numberOfLines={2}>{tr(n.data.body)}</AppText>
              </View>
              {!n.read && <View style={styles.dot} />}
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 6 },
});
