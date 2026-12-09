import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Button, Card, Chip, Empty, Field, Input, Screen, Segmented, Sheet } from '@/components/ui/kit';
import { api, ApiError } from '@/lib/api/client';
import { errorMessage, useRequests, useTeam } from '@/lib/api/queries';
import { hrWaitText, type Correction, type LeaveRequest, type Overtime } from '@/lib/api/types';
import { useAuth } from '@/lib/auth/AuthProvider';
import { fmt, STATUS } from '@/lib/format';
import { colors } from '@/theme';
import { useQueryClient } from '@tanstack/react-query';
import { showMessage } from '@/lib/dialog';
import { tr } from '@/lib/i18n';

type Pending = { kind: 'leave' | 'corrections' | 'overtime'; id: number; name: string; title: string; detail: string; reason: string; waiting?: string | null };

export default function TeamScreen() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'approvals' | 'today'>('approvals');
  const team = useTeam(can('requests.approve'));
  const leave = useRequests<LeaveRequest>('/leave/requests', 'approvals');
  const missed = useRequests<Correction>('/corrections', 'approvals');
  const overtime = useRequests<Overtime>('/overtime', 'approvals');
  const [deciding, setDeciding] = useState<{ item: Pending; approve: boolean } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const items: Pending[] = [
    ...(leave.data?.data ?? []).map((r) => ({ kind: 'leave' as const, id: r.id, name: r.user?.name ?? '', title: tr(r.type.name), detail: `${fmt.range(r.start_date, r.end_date)} · ${fmt.days(r.days)}`, reason: r.reason, waiting: hrWaitText(r, tr) })),
    ...(missed.data?.data ?? []).map((r) => ({ kind: 'corrections' as const, id: r.id, name: r.user?.name ?? '', title: tr(r.punch_type === 'in' ? 'Missed clock in' : 'Missed clock out'), detail: `${fmt.dayShort(r.work_date)} at ${r.requested_time}${r.session ? ` · ${r.session}` : ''}`, reason: r.reason })),
    ...(overtime.data?.data ?? []).map((r) => ({ kind: 'overtime' as const, id: r.id, name: r.user?.name ?? '', title: tr('Overtime {time}', { time: fmt.short(r.minutes) }), detail: `${fmt.dayShort(r.work_date)} · ${r.start_time}–${r.end_time}`, reason: r.reason })),
  ];
  const refresh = () => Promise.all([team.refetch(), leave.refetch(), missed.refetch(), overtime.refetch()]);

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    const path = deciding.item.kind === 'leave' ? '/leave/requests' : `/${deciding.item.kind}`;
    try {
      await api(`${path}/${deciding.item.id}/${deciding.approve ? 'approve' : 'reject'}`, { method: 'POST', body: { note: note || null } });
      setDeciding(null);
      setNote('');
      qc.invalidateQueries({ queryKey: [path] });
      qc.invalidateQueries({ queryKey: ['team'] });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // Someone else (supervisor or HR) decided it first: drop it from the list.
        setDeciding(null);
        setNote('');
        qc.invalidateQueries({ queryKey: [path] });
        showMessage(tr('Already decided'), errorMessage(e) ?? '');
      } else {
        showMessage(tr('Could not save'), errorMessage(e) ?? '');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('My Team')} back refreshControl={<RefreshControl refreshing={team.isRefetching} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
      <Segmented value={tab} onChange={setTab} items={[{ value: 'approvals', label: `${tr('To approve')}${items.length ? ` (${items.length})` : ''}` }, { value: 'today', label: tr('Today') }]} />
      {tab === 'approvals' ? (
        <View style={{ gap: 10, marginTop: 14 }}>
          {items.length === 0 && <Empty icon="checkmark-done-outline" title={tr('All caught up')} body={tr('Requests from your team will appear here.')} />}
          {items.map((i) => (
            <Card key={`${i.kind}${i.id}`} style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar name={i.name} size={40} />
                <View style={{ flex: 1 }}>
                  <AppText weight="semibold">{i.name}</AppText>
                  <AppText variant="caption" muted>{i.title} · {i.detail}</AppText>
                </View>
              </View>
              <AppText variant="label" weight="regular" muted>“{i.reason}”</AppText>
              {i.waiting && <AppText variant="caption" weight="medium" color={colors.amber}>{i.waiting}</AppText>}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title={tr('Reject')} variant="secondary" size="sm" icon="close" onPress={() => setDeciding({ item: i, approve: false })} style={{ flex: 1 }} />
                <Button title={tr('Approve')} size="sm" icon="checkmark" onPress={() => setDeciding({ item: i, approve: true })} style={{ flex: 1 }} />
              </View>
            </Card>
          ))}
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 14 }}>
          {team.data?.data.length === 0 && <Empty icon="people-outline" title={tr('No team members')} body={tr('People in the departments you head appear here.')} />}
          {team.data?.data.map((m) => {
            const status = m.today.status ?? 'upcoming';
            const first = m.today.punches?.find((p) => p.type === 'in');
            return (
              <Card key={m.id} style={styles.member}>
                <Avatar name={m.name} size={42} />
                <View style={{ flex: 1 }}>
                  <AppText weight="semibold">{m.name}</AppText>
                  <AppText variant="caption" muted>{first ? tr('In at {time}', { time: first.time }) : m.today.leave?.name ? tr(m.today.leave.name) : m.position ?? m.employee_code}</AppText>
                </View>
                <Chip label={tr(STATUS[status].label)} tone={STATUS[status].tone} />
              </Card>
            );
          })}
        </View>
      )}
      <Sheet open={!!deciding} onClose={() => setDeciding(null)} title={deciding?.approve ? tr('Approve request') : tr('Reject request')}>
        {deciding && (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Ionicons name={deciding.approve ? 'checkmark-circle' : 'close-circle'} size={22} color={deciding.approve ? colors.green : colors.red} />
              <AppText weight="medium" style={{ flex: 1 }}>{deciding.item.name} · {deciding.item.title}</AppText>
            </View>
            <Field label={deciding.approve ? tr('Message (optional)') : tr('Reason')} hint={tr('Sent to their phone.')}>
              <Input value={note} onChangeText={setNote} placeholder={deciding.approve ? tr('Enjoy!') : tr('Please choose another date')} multiline />
            </Field>
            <Button title={deciding.approve ? tr('Yes, approve') : tr('Reject')} variant={deciding.approve ? 'primary' : 'danger'} loading={busy} onPress={decide} />
          </View>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({ member: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 } });
