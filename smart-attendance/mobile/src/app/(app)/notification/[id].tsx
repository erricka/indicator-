import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Card, Chip, Screen, TONE } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage, keys } from '@/lib/api/queries';
import type { Notice } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { look, targetOf } from '@/lib/notices';
import { colors } from '@/theme';

const REQUEST_NAME: Record<string, string> = { leave: 'Leave', overtime: 'Overtime', correction: 'Missed punch' };

/** One notification in full: the whole message, when it came, who sent it, and where it leads. */
export default function NotificationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  // Shown at once from the list while the full copy loads (which also marks it read).
  const cached = qc.getQueryData<{ data: Notice[] }>(keys.notifications)?.data.find((n) => n.id === id);
  const q = useQuery({ queryKey: ['notification', id], queryFn: () => api<{ data: Notice; unread: number }>(`/notifications/${id}`) });
  useEffect(() => {
    if (q.data) void qc.invalidateQueries({ queryKey: keys.notifications });
  }, [q.data, qc]);

  const n = q.data?.data ?? cached;
  if (!n) {
    return (
      <Screen title={tr('Notification')} back>
        {q.isError ? <Banner text={errorMessage(q.error) ?? ''} /> : <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />}
      </Screen>
    );
  }

  const l = look(n.kind);
  const target = targetOf(n.data);
  const from = typeof n.data.from === 'string' ? n.data.from : null;
  const requestType = typeof n.data.request_type === 'string' ? REQUEST_NAME[n.data.request_type] : undefined;
  const status = n.data.status === 'approved' ? { label: tr('Approved'), tone: 'green' as const } : n.data.status === 'rejected' ? { label: tr('Rejected'), tone: 'red' as const } : null;

  return (
    <Screen title={tr('Notification')} back footer={target ? <Button title={target.label} icon="arrow-forward" onPress={() => router.push(target.to as never)} /> : undefined}>
      <Card style={{ marginTop: 4, gap: 14 }}>
        <View style={styles.head}>
          <View style={[styles.icon, { backgroundColor: TONE[l.tone].bg }]}><Ionicons name={l.icon} size={24} color={TONE[l.tone].fg} /></View>
          <View style={{ flex: 1 }}>
            <AppText variant="title" selectable>{tr(n.data.title)}</AppText>
            <AppText variant="caption" muted style={{ marginTop: 2 }}>{fmt.today(new Date(n.created_at))} · {fmt.clock(n.created_at)}</AppText>
          </View>
        </View>
        {(requestType || status) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {requestType && <Chip label={tr(requestType)} tone="blue" />}
            {status && <Chip label={status.label} tone={status.tone} />}
          </View>
        )}
        <AppText selectable style={{ lineHeight: 24 }}>{tr(n.data.body)}</AppText>
        {from && (
          <View style={styles.from}>
            <Ionicons name="person-circle-outline" size={18} color={colors.textSubtle} />
            <AppText variant="label" muted>{tr('From {name}', { name: from })}</AppText>
          </View>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  from: { flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
});
