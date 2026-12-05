import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, Card, Field, IconTile, Input, Screen, SectionTitle } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { useMe } from '@/lib/auth/AuthProvider';
import { showMessage } from '@/lib/dialog';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';
import { goBack } from '@/lib/nav';

type Department = { id: number; name: string; parent_id: number | null };

/** Admins: send a push announcement to everyone, or to chosen departments. */
export default function AnnounceScreen() {
  const { user } = useMe();
  const departments = useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Department[] }>('/departments').then((r) => r.data) });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ sent_to: number }>('/notifications/broadcast', { method: 'POST', body: { title: title.trim(), body: body.trim(), department_ids: picked.length ? picked : null } });
      showMessage(tr('Announcement sent'), tr('Sent to {n} people.', { n: r.sent_to }));
      goBack('/manage');
    } catch (e) {
      showMessage(tr('Could not send'), errorMessage(e) ?? '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Announcement')} back footer={<Button title={tr('Send announcement')} icon="paper-plane-outline" loading={busy} disabled={!title.trim() || !body.trim()} onPress={() => void send()} />}>
      <Field label={tr('Title')}>
        <Input value={title} onChangeText={setTitle} placeholder={tr('Office closed on Friday')} maxLength={100} />
      </Field>
      <Field label={tr('Message')}>
        <Input value={body} onChangeText={setBody} placeholder={tr('Write the details people need to know')} multiline maxLength={500} />
      </Field>

      <SectionTitle title={tr('Send to')} />
      <View style={styles.chips}>
        <Pressable onPress={() => setPicked([])} style={[styles.chip, picked.length === 0 && styles.chipOn]}>
          <AppText variant="label" weight="medium" color={picked.length === 0 ? '#fff' : colors.text}>{tr('Everyone')}</AppText>
        </Pressable>
        {departments.data?.map((d) => {
          const on = picked.includes(d.id);
          return (
            <Pressable key={d.id} onPress={() => toggle(d.id)} style={[styles.chip, on && styles.chipOn]}>
              {on && <Ionicons name="checkmark" size={14} color="#fff" />}
              <AppText variant="label" weight="medium" color={on ? '#fff' : colors.text}>{d.name}</AppText>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="caption" muted style={{ marginTop: 8 }}>{tr('Choosing a department includes its sub-departments.')}</AppText>

      <SectionTitle title={tr('Preview')} />
      <Card style={styles.preview}>
        <IconTile icon="megaphone-outline" tone="orange" size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText weight="semibold" numberOfLines={1}>{title.trim() || tr('Title')}</AppText>
          <AppText variant="caption" muted numberOfLines={3}>{body.trim() || tr('Your message appears here.')}</AppText>
          <AppText variant="caption" color={colors.textSubtle} style={{ marginTop: 2 }}>{tr('From {name}', { name: user.name })}</AppText>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  preview: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
});
