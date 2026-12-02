import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { appendPhotoFile, DateSheet, PhotoField, TimeSheet, type Photo } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Field, Input, Screen, Segmented, SelectBox } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { directUploads, uploadFile } from '@/lib/api/upload';
import { errorMessage, useCorrectionTypes, useTimetables } from '@/lib/api/queries';
import { fmt, isoDate } from '@/lib/format';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

export default function NewMissedScreen() {
  const qc = useQueryClient();
  const sessions = useTimetables();
  const types = useCorrectionTypes();
  const today = new Date();
  const [date, setDate] = useState(isoDate(today));
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [punchType, setPunchType] = useState<'in' | 'out'>('in');
  const [time, setTime] = useState('08:00');
  const [typeId, setTypeId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = sessions.data?.find((s) => s.id === sessionId) ?? sessions.data?.[0];
  const type = types.data?.find((t) => t.id === typeId) ?? types.data?.[0];

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const fields: Record<string, string> = { work_date: date, punch_type: punchType, requested_time: time, reason };
      if (session) fields.timetable_id = String(session.id);
      if (type) fields.correction_type_id = String(type.id);
      if (photo && directUploads()) {
        await api('/corrections', { method: 'POST', body: { ...fields, photo_key: await uploadFile('correction_attachment', photo) } });
      } else {
        const form = new FormData();
        Object.entries(fields).forEach(([k, v]) => form.append(k, v));
        if (photo) await appendPhotoFile(form, 'photo', photo);
        await api('/corrections', { method: 'POST', body: form });
      }
      qc.invalidateQueries({ queryKey: ['/corrections'] });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Missed Punch')} back footer={<Button title={tr('Send to approver')} onPress={submit} loading={busy} disabled={!reason.trim() || (type?.requires_attachment && !photo)} />}>
      <View style={{ gap: 18, marginTop: 4 }}>
        <Field label={tr('Day')}><SelectBox icon="calendar-outline" value={fmt.dayLabel(date)} placeholder={tr('Day')} onPress={() => setPicker('date')} /></Field>
        <Field label={tr('Session')}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {sessions.data?.map((s) => {
              const on = s.id === session?.id;
              return (
                <Pressable key={s.id} onPress={() => (setSessionId(s.id), setTime((punchType === 'in' ? s.start_time : s.end_time).slice(0, 5)))} style={{ flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                  <AppText weight="semibold" color={on ? colors.primary : colors.text}>{tr(s.name)}</AppText>
                  <AppText variant="caption" muted>{s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}</AppText>
                </Pressable>
              );
            })}
          </View>
        </Field>
        <Field label={tr('I forgot to')}>
          <Segmented value={punchType} onChange={(v) => (setPunchType(v), session && setTime((v === 'in' ? session.start_time : session.end_time).slice(0, 5)))} items={[{ value: 'in', label: tr('Clock in') }, { value: 'out', label: tr('Clock out') }]} />
        </Field>
        <Field label={tr('Actual time')}><SelectBox icon="time-outline" value={time} placeholder="08:00" onPress={() => setPicker('time')} /></Field>
        <Field label={tr('Type')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {types.data?.map((t) => {
              const on = t.id === type?.id;
              return (
                <Pressable key={t.id} onPress={() => setTypeId(t.id)} style={{ paddingHorizontal: 12, height: 38, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                  <AppText variant="label" color={on ? colors.primary : colors.text}>{tr(t.name)}</AppText>
                </Pressable>
              );
            })}
          </View>
        </Field>
        <Field label={tr('Reason')}><Input value={reason} onChangeText={setReason} placeholder={tr('My phone battery died at the gate')} multiline /></Field>
        <Field label={type?.requires_attachment ? tr('Photo (required)') : tr('Photo (optional)')} hint={tr('A photo helps your approver, e.g. of you at the site.')}>
          <PhotoField value={photo} onChange={setPhoto} label={tr('Choose')} />
        </Field>
        {error && <Banner text={error} />}
      </View>
      <DateSheet open={picker === 'date'} onClose={() => setPicker(null)} value={date} max={isoDate(today)} min={isoDate(new Date(today.getTime() - 31 * 86400000))} onChange={setDate} />
      <TimeSheet open={picker === 'time'} onClose={() => setPicker(null)} value={time} onChange={setTime} />
    </Screen>
  );
}
