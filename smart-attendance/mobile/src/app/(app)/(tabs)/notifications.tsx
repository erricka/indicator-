import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Card, Empty, Screen, TONE, type IconName, type Tone } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { keys, useAction, useNotifications } from '@/lib/api/queries';
import type { Notice } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

function look(kind: string): { icon: IconName; tone: Tone } {
  if (kind.endsWith('approved')) return { icon: 'checkmark-circle-outline', tone: 'green' };
  if (kind.endsWith('rejected')) return { icon: 'close-circle-outline', tone: 'red' };
  if (kind.endsWith('submitted')) return { icon: 'document-text-outline', tone: 'amber' };
  if (kind === 'announcement') return { icon: 'megaphone-outline', tone: 'purple' };
  if (kind.startsWith('reminder')) return { icon: 'alarm-outline', tone: 'orange' };
  return { icon: 'notifications-outline', tone: 'blue' };
}

const TARGET: Record<string, string> = { leave: '/leave', corrections: '/missed', overtime: '/overtime', team: '/team', attendance: '/', employees: '/hr/employees', holidays: '/notifications' };

export default function NotificationsScreen() {
  const q = useNotifications();
  const readAll = useAction(() => api('/notifications/read-all', { method: 'POST' }), [keys.notifications]);
  const read = useAction((id: string) => api(`/notifications/${id}/read`, { method: 'POST' }), [keys.notifications]);
  const open = (n: Notice) => {
    if (!n.read) read.mutate(n.id);
    const to = n.data.screen ? TARGET[n.data.screen] : undefined;
    if (to) router.push(to as never);
  };
  const unread = q.data?.unread ?? 0;
  return (
    <Screen
      title={tr('Notifications')}
      tabBar
      right={unread > 0 ? <Pressable onPress={() => readAll.mutate(undefined)} hitSlop={8}><AppText variant="label" weight="semibold" color={colors.primary}>{tr('Read all')}</AppText></Pressable> : undefined}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}>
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
                <AppText variant="label" muted weight="regular" numberOfLines={3}>{tr(n.data.body)}</AppText>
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
