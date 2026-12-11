import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { SubstituteSheet } from '@/components/SubstituteSheet';
import { appendPhotoFile, DateSheet, PhotoField, TimeSheet, type Photo } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Button, Card, Field, Input, Screen, Segmented, SelectBox } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { directUploads, uploadFile } from '@/lib/api/upload';
import { errorMessage, keys, useApprover, useBalances, useLeaveTypes } from '@/lib/api/queries';
import type { Colleague } from '@/lib/api/types';
import { fmt, isoDate } from '@/lib/format';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';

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
  const [picker, setPicker] = useState<'start' | 'end' | 'from' | 'to' | 'substitute' | null>(null);
  const [substitute, setSubstitute] = useState<Colleague | null>(null);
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
      if (substitute) fields.substitute_id = String(substitute.id);
      let body: FormData | Record<string, string> = fields;
      if (photo && directUploads()) {
        body = { ...fields, attachment_key: await uploadFile('leave_attachment', photo) };
      } else if (photo) {
        const form = new FormData();
        Object.entries(fields).forEach(([k, v]) => form.append(k, v));
        await appendPhotoFile(form, 'attachment', photo);
        body = form;
      }
      await api('/leave/requests', { method: 'POST', body });
      qc.invalidateQueries({ queryKey: ['/leave/requests'] });
      qc.invalidateQueries({ queryKey: keys.balances });
      goBack('/leave');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Request Leave')} back footer={<Button title={tr('Submit request')} onPress={submit} loading={busy} disabled={!type || !reason.trim() || (type.requires_attachment && !photo)} />}>
      <View style={{ gap: 18, marginTop: 4 }}>
        <Field label={tr('Leave type')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {types.data?.map((t) => {
              const on = t.id === type?.id;
              return (
                <Pressable key={t.id} onPress={() => setTypeId(t.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.color ?? colors.purple }} />
                  <AppText variant="label" color={on ? colors.primary : colors.text}>{tr(t.name)}</AppText>
                </Pressable>
              );
            })}
          </View>
          {balance && <AppText variant="caption" muted>{tr(balance.is_paid ? '{left} of {total} days left · paid' : '{left} of {total} days left · unpaid', { left: balance.remaining, total: balance.entitled })}</AppText>}
        </Field>
        <Field label={tr('Duration')}>
          <Segmented value={part} onChange={setPart} items={[{ value: 'full', label: tr('Full Day') }, { value: 'am', label: tr('Morning') }, { value: 'pm', label: tr('Afternoon') }, { value: 'time', label: tr('Time') }]} />
        </Field>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Field label={single ? tr('Date') : tr('From')}><SelectBox icon="calendar-outline" value={fmt.dayShort(start)} placeholder={tr('Date')} onPress={() => setPicker('start')} /></Field></View>
          {!single && <View style={{ flex: 1 }}><Field label={tr('To')}><SelectBox icon="calendar-outline" value={fmt.dayShort(end)} placeholder={tr('Date')} onPress={() => setPicker('end')} /></Field></View>}
        </View>
        {part === 'time' && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label={tr('Start time')}><SelectBox icon="time-outline" value={from} placeholder="08:00" onPress={() => setPicker('from')} /></Field></View>
            <View style={{ flex: 1 }}><Field label={tr('End time')}><SelectBox icon="time-outline" value={to} placeholder="10:00" onPress={() => setPicker('to')} /></Field></View>
          </View>
        )}
        <Field label={tr('Reason')}><Input value={reason} onChangeText={setReason} placeholder={tr('Family trip to Kampot')} multiline /></Field>
        <Field label={type?.requires_attachment ? tr('Document (required)') : tr('Attachment (optional)')} hint={tr('e.g. a medical certificate.')}>
          <PhotoField value={photo} onChange={setPhoto} label={tr('Choose')} />
        </Field>
        <Field label={tr('Substitute (optional)')} hint={substitute ? tr('{name} is asked to accept first. Then your request goes for approval.', { name: substitute.name }) : tr('The colleague who covers your work while you are away.')}>
          <SelectBox icon="people-outline" value={substitute ? substitute.name : tr('No substitute')} placeholder={tr('No substitute')} onPress={() => setPicker('substitute')} />
        </Field>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {approver.data?.head && approver.data.route !== 'hr' ? <Avatar name={approver.data.head.name} size={40} /> : null}
          <View style={{ flex: 1 }}>
            <AppText variant="caption" muted>{tr('Approval by')}</AppText>
            <AppText weight="semibold">
              {approver.data?.route === 'hr' || !approver.data?.head
                ? tr('Company admin (HR)')
                : approver.data.route === 'head_then_hr'
                  ? tr('{name}, then HR', { name: approver.data.head.name })
                  : approver.data.head.name}
            </AppText>
          </View>
        </Card>
        {error && <Banner text={error} />}
      </View>
      <DateSheet open={picker === 'start'} onClose={() => setPicker(null)} value={start} onChange={(v) => (setStart(v), v > end && setEnd(v))} />
      <DateSheet open={picker === 'end'} onClose={() => setPicker(null)} value={end} min={start} onChange={setEnd} />
      <TimeSheet open={picker === 'from'} onClose={() => setPicker(null)} value={from} onChange={setFrom} />
      <TimeSheet open={picker === 'to'} onClose={() => setPicker(null)} value={to} onChange={setTo} />
      <SubstituteSheet open={picker === 'substitute'} onClose={() => setPicker(null)} value={substitute?.id ?? null} onChange={setSubstitute} />
    </Screen>
  );
}
