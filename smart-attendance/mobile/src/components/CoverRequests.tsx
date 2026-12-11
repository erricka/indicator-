import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Button, Card, Input, Sheet } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage, keys, useAction, useRequests } from '@/lib/api/queries';
import type { LeaveRequest } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

/** Colleagues who asked me to cover their leave: accept or decline. */
export function CoverRequests() {
  const list = useRequests<LeaveRequest>('/leave/requests', 'cover', 'pending');
  const answer = useAction(({ id, accept, note }: { id: number; accept: boolean; note?: string }) =>
    api(`/leave/requests/${id}/cover/${accept ? 'accept' : 'decline'}`, { method: 'POST', body: { note: note || undefined } }), [['/leave/requests'], keys.notifications]);
  const [declining, setDeclining] = useState<LeaveRequest | null>(null);
  const [note, setNote] = useState('');
  const asks = (list.data?.data ?? []).filter((r) => r.waiting_for === 'substitute' && r.substitute?.status === 'pending');
  if (asks.length === 0) return null;

  return (
    <View style={{ gap: 10, marginBottom: 14 }}>
      <AppText weight="semibold">{tr('Asked to cover for a colleague')}</AppText>
      {answer.error && <Banner text={errorMessage(answer.error) ?? ''} />}
      {asks.map((r) => (
        <Card key={r.id} style={{ gap: 8, borderColor: colors.primary }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={r.user?.name ?? '?'} size={36} />
            <View style={{ flex: 1 }}>
              <AppText weight="semibold" numberOfLines={1}>{tr('{name} asked you to cover', { name: r.user?.name ?? '' })}</AppText>
              <AppText variant="caption" muted>{tr(r.type.name)} · {fmt.range(r.start_date, r.end_date)} · {fmt.days(r.days)}</AppText>
            </View>
          </View>
          {r.reason ? <AppText variant="caption" muted numberOfLines={2}>“{r.reason}”</AppText> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button size="sm" variant="secondary" title={tr('Decline')} onPress={() => (setNote(''), setDeclining(r))} style={{ flex: 1 }} />
            <Button size="sm" variant="success" icon="checkmark" title={tr('Accept')} loading={answer.isPending && answer.variables?.id === r.id && answer.variables.accept} onPress={() => answer.mutate({ id: r.id, accept: true })} style={{ flex: 1 }} />
          </View>
        </Card>
      ))}
      <Sheet open={declining !== null} onClose={() => setDeclining(null)} title={tr('Decline covering')}>
        <View style={{ gap: 12 }}>
          <AppText muted>{tr('{name} will be told, and can choose someone else.', { name: declining?.user?.name ?? '' })}</AppText>
          <Input value={note} onChangeText={setNote} placeholder={tr('Reason (optional)')} maxLength={255} multiline />
          <Button variant="danger" title={tr('Decline')} loading={answer.isPending} onPress={() => declining && answer.mutate({ id: declining.id, accept: false, note: note.trim() }, { onSuccess: () => setDeclining(null) })} />
        </View>
      </Sheet>
    </View>
  );
}
