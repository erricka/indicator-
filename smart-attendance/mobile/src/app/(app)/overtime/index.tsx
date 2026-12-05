import { router } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { RequestRow } from '@/components/RequestRow';
import { Empty, Fab, Screen } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { useAction, useRequests } from '@/lib/api/queries';
import type { Overtime } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

export default function OvertimeScreen() {
  const list = useRequests<Overtime>('/overtime', 'mine');
  const cancel = useAction((id: number) => api(`/overtime/${id}/cancel`, { method: 'POST' }), [['/overtime']]);
  return (
    <>
      <Screen title={tr('Overtime')} back refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}>
        <View style={{ gap: 10, marginTop: 4, paddingBottom: 72 }}>
          {list.data?.data.length === 0 && <Empty icon="timer-outline" title={tr('No overtime yet')} body={tr("Worked late? Send a request so it's counted.")} />}
          {list.data?.data.map((r) => (
            <RequestRow key={r.id} title={tr('Overtime {time}', { time: fmt.short(r.minutes) })} detail={`${fmt.dayLabel(r.work_date)} · ${r.start_time}–${r.end_time}`} reason={r.reason} status={r.status}
              approver={r.approver?.name} decidedBy={r.decided_by?.name} note={r.response_note} createdAt={r.created_at} onCancel={() => cancel.mutate(r.id)} />
          ))}
        </View>
      </Screen>
      <Fab label={tr('Request overtime')} onPress={() => router.push('/overtime/new')} />
    </>
  );
}
