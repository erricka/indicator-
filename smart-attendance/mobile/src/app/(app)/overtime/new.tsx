import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { DateSheet, TimeSheet } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Card, Field, Input, Screen, SelectBox } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { fmt, isoDate } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export default function NewOvertimeScreen() {
  const qc = useQueryClient();
  const [date, setDate] = useState(isoDate(new Date()));
  const [start, setStart] = useState('17:00');
  const [end, setEnd] = useState('19:00');
  const [reason, setReason] = useState('');
  const [picker, setPicker] = useState<'date' | 'start' | 'end' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An end at or before the start is the next morning (22:00 → 01:00), as the server counts it.
  const minutes = (toMin(end) - toMin(start) + 1440) % 1440;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/overtime', { method: 'POST', body: { work_date: date, start_time: start, end_time: end, reason } });
      qc.invalidateQueries({ queryKey: ['/overtime'] });
      goBack('/overtime');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Request Overtime')} back footer={<Button title={tr('Send request')} onPress={submit} loading={busy} disabled={!reason.trim() || minutes <= 0} />}>
      <View style={{ gap: 18, marginTop: 4 }}>
        <Field label={tr('Day')}><SelectBox icon="calendar-outline" value={fmt.dayLabel(date)} placeholder={tr('Day')} onPress={() => setPicker('date')} /></Field>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Field label={tr('From')}><SelectBox icon="time-outline" value={start} placeholder="17:00" onPress={() => setPicker('start')} /></Field></View>
          <View style={{ flex: 1 }}><Field label={tr('To')}><SelectBox icon="time-outline" value={end} placeholder="19:00" onPress={() => setPicker('end')} /></Field></View>
        </View>
        <Card style={{ alignItems: 'center' }}><AppText variant="caption" muted>{tr('Total')}</AppText><AppText variant="title">{minutes > 0 ? fmt.long(minutes) : '—'}</AppText></Card>
        <Field label={tr('What did you work on?')}><Input value={reason} onChangeText={setReason} placeholder={tr('Month-end stock count')} multiline /></Field>
        {error && <Banner text={error} />}
      </View>
      <DateSheet open={picker === 'date'} onClose={() => setPicker(null)} value={date} onChange={setDate} />
      <TimeSheet open={picker === 'start'} onClose={() => setPicker(null)} value={start} onChange={setStart} />
      <TimeSheet open={picker === 'end'} onClose={() => setPicker(null)} value={end} onChange={setEnd} />
    </Screen>
  );
}
