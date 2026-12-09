import { router } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { RequestRow } from '@/components/RequestRow';
import { Banner, Empty, Fab, Screen } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { useAction, useRequests } from '@/lib/api/queries';
import type { Correction } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

export default function MissedScreen() {
  const list = useRequests<Correction>('/corrections', 'mine');
  const cancel = useAction((id: number) => api(`/corrections/${id}/cancel`, { method: 'POST' }), [['/corrections']]);
  return (
    <>
      <Screen title={tr('Missed Punch')} back refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}>
        <Banner tone="blue" icon="information-circle-outline" text={tr('Forgot to clock in or out? Ask your head of department to add it. You can fix days up to 31 days back.')} />
        <View style={{ gap: 10, marginTop: 14, paddingBottom: 72 }}>
          {list.data?.data.length === 0 && <Empty icon="finger-print-outline" title={tr('No missed punches')} body={tr('Great — your record is complete.')} />}
          {list.data?.data.map((r) => (
            <RequestRow
              key={r.id}
              title={tr(r.punch_type === 'in' ? 'Missed clock in at {time}' : 'Missed clock out at {time}', { time: r.requested_time })}
              detail={`${fmt.dayLabel(r.work_date)}${r.session ? ` · ${tr(r.session)}` : ''}${r.type ? ` · ${tr(r.type.name)}` : ''}`}
              reason={r.reason}
              status={r.status}
              approver={r.approver?.name}
              decidedBy={r.decided_by?.name}
              note={r.response_note}
              createdAt={r.created_at}
              onCancel={() => cancel.mutate(r.id)}
            />
          ))}
        </View>
      </Screen>
      <Fab label={tr('Report a missed punch')} onPress={() => router.push('/missed/new')} />
    </>
  );
}
