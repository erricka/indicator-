import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { CoverRequests } from '@/components/CoverRequests';
import { LeaveHistorySheet } from '@/components/LeaveHistorySheet';
import { SubstituteSheet } from '@/components/SubstituteSheet';
import { RequestRow } from '@/components/RequestRow';
import { hrWaitText } from '@/lib/api/types';
import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Card, Empty, Fab, Screen, Segmented } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage, keys, useAction, useBalances, useRequests } from '@/lib/api/queries';
import type { Balance, LeaveRequest } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

const PART = { full: '', am: ' · Morning', pm: ' · Afternoon', time: '' } as const;

export default function LeaveScreen() {
  const [tab, setTab] = useState<'all' | 'pending' | 'history'>('all');
  const balances = useBalances();
  const [history, setHistory] = useState<Balance | null>(null);
  const list = useRequests<LeaveRequest>('/leave/requests', 'mine');
  const cancel = useAction((id: number) => api(`/leave/requests/${id}/cancel`, { method: 'POST' }), [['/leave/requests'], keys.balances]);
  // A pending request waiting on its substitute: pick someone else, or send it on without one.
  const [changing, setChanging] = useState<LeaveRequest | null>(null);
  const setSubstitute = useAction(({ id, substitute }: { id: number; substitute: number | null }) => api(`/leave/requests/${id}/substitute`, { method: 'POST', body: { substitute_id: substitute } }), [['/leave/requests']]);
  const rows = (list.data?.data ?? []).filter((r) => tab === 'all' || (tab === 'pending' ? r.status === 'pending' : r.status !== 'pending'));
  const annual = balances.data?.find((b) => b.code === 'annual') ?? balances.data?.[0];
  const size = 128;
  const r = 54;
  const c = 2 * Math.PI * r;

  return (
    <>
      <Screen title={tr('Leave')} back refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void Promise.all([list.refetch(), balances.refetch()])} tintColor={colors.primary} />}>
        <CoverRequests />
        <Card style={styles.summary} onPress={annual ? () => setHistory(annual) : undefined}>
          <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={size} height={size} style={{ position: 'absolute' }}>
              <Circle cx={64} cy={64} r={r} stroke={colors.primarySoft} strokeWidth={12} fill="none" />
              <Circle cx={64} cy={64} r={r} stroke={colors.primary} strokeWidth={12} fill="none" strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - (annual?.entitled ? annual.remaining / annual.entitled : 0))} transform="rotate(-90 64 64)" />
            </Svg>
            <AppText weight="semibold" style={{ fontSize: 26, lineHeight: 32 }}>{annual?.remaining ?? '—'}</AppText>
            <AppText variant="caption" muted>{tr('days left')}</AppText>
          </View>
          <View style={{ flex: 1, gap: 10 }}>
            <AppText weight="semibold">{tr(annual?.name ?? 'Annual leave')}</AppText>
            {[[tr('Entitled'), annual?.entitled], [tr('Used'), annual?.used], [tr('Pending'), annual?.pending]].map(([l, v]) => (
              <View key={l as string} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText variant="label" muted weight="regular">{l as string}</AppText>
                <AppText variant="label" weight="semibold">{v === undefined ? '—' : fmt.days(Number(v))}</AppText>
              </View>
            ))}
          </View>
        </Card>
        <View style={styles.others}>
          {balances.data?.filter((b) => b !== annual).map((b) => (
            <Pressable key={b.leave_type_id} style={({ pressed }) => [styles.other, pressed && { opacity: 0.8 }]} onPress={() => setHistory(b)} accessibilityLabel={tr('History of {name}', { name: tr(b.name) })}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: b.color ?? colors.purple }} />
                <AppText variant="caption" muted numberOfLines={1}>{tr(b.name).replace(' leave', '')}</AppText>
              </View>
              <AppText weight="semibold">{b.remaining}<AppText variant="caption" muted> / {b.entitled}</AppText></AppText>
            </Pressable>
          ))}
        </View>
        <AppText variant="caption" muted style={{ textAlign: 'center', marginTop: 8 }}>{tr('Tap a balance to see every change to it.')}</AppText>
        <View style={{ marginTop: 12 }}>
          <Segmented value={tab} onChange={setTab} items={[{ value: 'all', label: tr('All') }, { value: 'pending', label: tr('Pending') }, { value: 'history', label: tr('History') }]} />
        </View>
        <View style={{ gap: 10, marginTop: 14, paddingBottom: 72 }}>
          {setSubstitute.error && <Banner text={errorMessage(setSubstitute.error) ?? ''} />}
          {rows.length === 0 && !list.isLoading && <Empty icon="airplane-outline" title={tr('No leave requests')} body={tr('Tap + to request time off.')} />}
          {rows.map((r) => (
            <RequestRow
              key={r.id}
              title={tr(r.type.name)}
              accent={r.type.color}
              detail={`${fmt.range(r.start_date, r.end_date)}${r.part === 'time' ? ` · ${r.start_time}–${r.end_time}` : PART[r.part] ? ` · ${tr(PART[r.part].replace(' · ', ''))}` : ''} · ${fmt.days(r.days)}`}
              reason={r.reason}
              status={r.status}
              approver={r.approver?.name}
              waiting={hrWaitText(r, tr)}
              decidedBy={r.decided_by?.name}
              note={r.response_note}
              createdAt={r.created_at}
              onCancel={() => cancel.mutate(r.id)}
              footer={r.status === 'pending' && r.waiting_for === 'substitute' ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <Button size="sm" variant="secondary" icon="people-outline" title={r.substitute?.status === 'declined' ? tr('Choose someone else') : tr('Change substitute')} onPress={() => setChanging(r)} style={{ flex: 1 }} />
                  <Button size="sm" variant="secondary" icon="send-outline" title={tr('Send without')} loading={setSubstitute.isPending && setSubstitute.variables?.id === r.id} onPress={() => setSubstitute.mutate({ id: r.id, substitute: null })} style={{ flex: 1 }} />
                </View>
              ) : undefined}
            />
          ))}
        </View>
      </Screen>
      <Fab label={tr('Request leave')} onPress={() => router.push('/leave/new')} />
      <SubstituteSheet open={changing !== null} onClose={() => setChanging(null)} value={changing?.substitute?.id ?? null} onChange={(c) => changing && setSubstitute.mutate({ id: changing.id, substitute: c?.id ?? null })} />
      <LeaveHistorySheet balanceId={history?.balance_id ?? null} title={history ? tr(history.name) : ''} onClose={() => setHistory(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 4 },
  others: { flexDirection: 'row', gap: 8, marginTop: 10 },
  other: { flex: 1, gap: 2, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
});
