import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { appendPhoto, DateSheet, PhotoField, TimeSheet, type Photo } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Button, Card, Field, Input, Screen, Segmented, SelectBox } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage, keys, useApprover, useBalances, useLeaveTypes } from '@/lib/api/queries';
import { fmt, isoDate } from '@/lib/format';
import { colors } from '@/theme';

type Part = 'full' | 'am' | 'pm' | 'time';

export default function NewLeaveScreen() {
  const qc = useQueryClient();
  const types = useLeaveTypes();
  const balances = useBalances();
  const approver = useApprover();
  const today = isoDate(new Date());
  const [typeId, setTypeId] = useState<number | null>(null);
  const [part, setPart] = useState<Part>('full');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [from, setFrom] = useState('08:00');
  const [to, setTo] = useState('10:00');
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [picker, setPicker] = useState<'start' | 'end' | 'from' | 'to' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const type = types.data?.find((t) => t.id === typeId) ?? types.data?.[0];
  const balance = balances.data?.find((b) => b.leave_type_id === type?.id);
  const single = part !== 'full';

  const submit = async () => {
    if (!type) return;
    setBusy(true);
    setError(null);
    try {
      const fields: Record<string, string> = { leave_type_id: String(type.id), start_date: start, end_date: single ? start : end, part, reason };
      if (part === 'time') Object.assign(fields, { start_time: from, end_time: to });
      let body: FormData | Record<string, string> = fields;
      if (photo) {
        const form = new FormData();
        Object.entries(fields).forEach(([k, v]) => form.append(k, v));
        appendPhoto(form, 'attachment', photo);
        body = form;
      }
      await api('/leave/requests', { method: 'POST', body });
      qc.invalidateQueries({ queryKey: ['/leave/requests'] });
      qc.invalidateQueries({ queryKey: keys.balances });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Request Leave" back footer={<Button title="Submit request" onPress={submit} loading={busy} disabled={!type || !reason.trim() || (type.requires_attachment && !photo)} />}>
      <View style={{ gap: 18, marginTop: 4 }}>
        <Field label="Leave type">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {types.data?.map((t) => {
              const on = t.id === type?.id;
              return (
                <Pressable key={t.id} onPress={() => setTypeId(t.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.color ?? colors.purple }} />
                  <AppText variant="label" color={on ? colors.primary : colors.text}>{t.name}</AppText>
                </Pressable>
              );
            })}
          </View>
          {balance && <AppText variant="caption" muted>{balance.remaining} of {balance.entitled} days left · {balance.is_paid ? 'paid' : 'unpaid'}</AppText>}
        </Field>
        <Field label="Duration">
          <Segmented value={part} onChange={setPart} items={[{ value: 'full', label: 'Full Day' }, { value: 'am', label: 'Morning' }, { value: 'pm', label: 'Afternoon' }, { value: 'time', label: 'Time' }]} />
        </Field>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Field label={single ? 'Date' : 'From'}><SelectBox icon="calendar-outline" value={fmt.dayShort(start)} placeholder="Date" onPress={() => setPicker('start')} /></Field></View>
          {!single && <View style={{ flex: 1 }}><Field label="To"><SelectBox icon="calendar-outline" value={fmt.dayShort(end)} placeholder="Date" onPress={() => setPicker('end')} /></Field></View>}
        </View>
        {part === 'time' && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Start time"><SelectBox icon="time-outline" value={from} placeholder="08:00" onPress={() => setPicker('from')} /></Field></View>
            <View style={{ flex: 1 }}><Field label="End time"><SelectBox icon="time-outline" value={to} placeholder="10:00" onPress={() => setPicker('to')} /></Field></View>
          </View>
        )}
        <Field label="Reason"><Input value={reason} onChangeText={setReason} placeholder="Family trip to Kampot" multiline /></Field>
        <Field label={type?.requires_attachment ? 'Document (required)' : 'Attachment (optional)'} hint="e.g. a medical certificate.">
          <PhotoField value={photo} onChange={setPhoto} label="Choose" />
        </Field>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {approver.data ? <Avatar name={approver.data.name} size={40} /> : null}
          <View style={{ flex: 1 }}>
            <AppText variant="caption" muted>Approval by</AppText>
            <AppText weight="semibold">{approver.data?.name ?? 'Company admin (HR)'}</AppText>
          </View>
        </Card>
        {error && <Banner text={error} />}
      </View>
      <DateSheet open={picker === 'start'} onClose={() => setPicker(null)} value={start} onChange={(v) => (setStart(v), v > end && setEnd(v))} />
      <DateSheet open={picker === 'end'} onClose={() => setPicker(null)} value={end} min={start} onChange={setEnd} />
      <TimeSheet open={picker === 'from'} onClose={() => setPicker(null)} value={from} onChange={setFrom} />
      <TimeSheet open={picker === 'to'} onClose={() => setPicker(null)} value={to} onChange={setTo} />
    </Screen>
  );
}
