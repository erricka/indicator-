import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Button, Card, Chip, IconTile, Screen, SectionTitle, Sheet, TONE, type IconName, type Tone } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage, useEmployee, useJobHistory, usePersonDays } from '@/lib/api/queries';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { confirmAction, showMessage } from '@/lib/dialog';
import { STATUS, companyToday, fmt, isoDate, parseDate } from '@/lib/format';
import { formatDate, tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { colors } from '@/theme';

const daysBefore = (d: string, n: number) => {
  const x = parseDate(d);
  x.setDate(x.getDate() - n);
  return isoDate(x);
};

/** One employee for HR: contact, the last seven days, connect-phone QR and password reset. */
export default function EmployeeScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { user: me } = useMe();
  const { can } = useAuth();
  const qc = useQueryClient();
  const today = companyToday();
  const person = useEmployee(id);
  const days = usePersonDays(id, daysBefore(today, 6), today);
  const jobs = useJobHistory(id);
  const [invite, setInvite] = useState<{ payload: string; link?: string; company: string; employee_code: string } | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = person.data;

  const openInvite = async () => {
    setBusy(true);
    try {
      setInvite(await api(`/employees/${id}/invite`));
    } catch (e) {
      showMessage(tr('Could not load'), errorMessage(e) ?? '');
    } finally {
      setBusy(false);
    }
  };
  const resetPassword = () =>
    confirmAction(tr('Reset password?'), tr('{name} will sign in with a temporary password and choose a new one.', { name: p?.name ?? '' }), tr('Reset'), async () => {
      try {
        const r = await api<{ password: string | null }>(`/employees/${id}/reset-password`, { method: 'POST', body: {} });
        setPassword(r.password);
      } catch (e) {
        showMessage(tr('Could not save'), errorMessage(e) ?? '');
      }
    }, true);

  const remove = () =>
    confirmAction(
      tr('Remove {name}?', { name: p?.name ?? '' }),
      tr('Use this when someone has left the company. They are signed out and can no longer use the app, their open requests are withdrawn, and they leave the staff list. Their past attendance stays in the reports.'),
      tr('Remove'),
      async () => {
        try {
          await api(`/employees/${id}`, { method: 'DELETE', body: {} });
          await Promise.all([qc.invalidateQueries({ queryKey: ['employees'] }), qc.invalidateQueries({ queryKey: ['employee', id] })]);
          showMessage(tr('Removed'), tr('{name} was removed from the staff list.', { name: p?.name ?? '' }));
          goBack();
        } catch (e) {
          showMessage(tr('Could not remove'), errorMessage(e) ?? '');
        }
      },
      true,
    );

  const actions: { icon: IconName; tone: Tone; label: string; onPress: () => void; show: boolean }[] = [
    { icon: 'qr-code-outline', tone: 'blue', label: tr('Connect their phone'), onPress: () => void openInvite(), show: p?.status === 'active' },
    { icon: 'key-outline', tone: 'amber', label: tr('Reset password'), onPress: resetPassword, show: p?.id !== me.id && p?.role !== 'staff' && can('staff.manage', 'staff.create') },
    { icon: 'person-remove-outline', tone: 'red', label: tr('Remove (left the company)'), onPress: remove, show: p?.id !== me.id && p?.status === 'active' && can('staff.manage') },
  ];
  const week = days.data ?? [];
  const worked = week.reduce((n, d) => n + d.worked_minutes, 0);
  const late = week.reduce((n, d) => n + d.late_count, 0);

  return (
    <Screen title={tr('Employee')} back>
      {person.error && <Banner text={errorMessage(person.error) ?? ''} />}
      {p && (
        <>
          <Card style={styles.hero}>
            <Avatar name={p.name} size={72} src={p.avatar_url} />
            <AppText variant="title" style={{ marginTop: 10, textAlign: 'center' }}>{p.name}</AppText>
            <AppText muted>{p.position ?? tr(p.role === 'staff' ? 'Staff' : p.role === 'admin' ? 'Admin' : 'Supervisor')}</AppText>
            <View style={styles.chips}>
              <Chip label={p.employee_code} icon="id-card-outline" tone="blue" />
              {p.department && <Chip label={p.department.name} icon="business-outline" />}
              <Chip label={p.status === 'active' ? tr('Active') : tr('Inactive')} tone={p.status === 'active' ? 'green' : 'red'} />
            </View>
            <View style={styles.details} accessibilityLabel={tr('Contact details')}>
              <AppText variant="label" muted>{tr('Phone number')}</AppText>
              <AppText weight="semibold" selectable>{p.phone ?? '—'}</AppText>
              <AppText variant="label" muted style={{ marginTop: 8 }}>{tr('Email')}</AppText>
              <AppText weight="semibold" selectable>{p.email ?? '—'}</AppText>
            </View>
            <View style={styles.contact}>
              <Button title={tr('Call')} icon="call-outline" size="sm" variant="secondary" disabled={!p.phone} onPress={() => void Linking.openURL(`tel:${p.phone}`)} style={{ flex: 1 }} />
              <Button title={tr('Email')} icon="mail-outline" size="sm" variant="secondary" disabled={!p.email} onPress={() => void Linking.openURL(`mailto:${p.email}`)} style={{ flex: 1 }} />
            </View>
          </Card>

          <SectionTitle title={tr('Last 7 days')} />
          <Card>
            <View style={styles.week}>
              {week.map((d) => {
                const s = STATUS[d.status] ?? STATUS.upcoming;
                const tone = TONE[s.tone];
                return (
                  <View key={d.date} style={{ alignItems: 'center', gap: 6, flex: 1 }}>
                    <AppText variant="caption" muted>{formatDate(parseDate(d.date), { weekday: 'short' }).slice(0, 3)}</AppText>
                    <View style={[styles.dayDot, { backgroundColor: tone.bg, borderColor: d.date === today ? colors.primary : 'transparent' }]}>
                      <AppText variant="caption" weight="semibold" color={tone.fg}>{parseDate(d.date).getDate()}</AppText>
                    </View>
                  </View>
                );
              })}
            </View>
            <View style={styles.weekStats}>
              <AppText variant="caption" muted>{tr('Worked')} <AppText variant="caption" weight="semibold">{fmt.short(worked)}</AppText></AppText>
              <AppText variant="caption" muted>{tr('Late')} <AppText variant="caption" weight="semibold">{late}</AppText></AppText>
            </View>
          </Card>
          <View style={{ gap: 8, marginTop: 10 }}>
            {[...week].reverse().filter((d) => d.scheduled || d.punches.length > 0 || d.leave).map((d) => {
              const s = STATUS[d.status] ?? STATUS.upcoming;
              const ins = d.punches.filter((x) => x.type === 'in');
              const outs = d.punches.filter((x) => x.type === 'out');
              return (
                <Card key={d.date} style={styles.dayRow}>
                  <View style={{ flex: 1 }}>
                    <AppText weight="medium">{fmt.dayShort(d.date)}</AppText>
                    <AppText variant="caption" muted>
                      {d.leave ? tr(d.leave.name) : d.holiday ?? (ins.length ? `${ins[0].time} – ${outs.length ? outs[outs.length - 1].time : '…'}` : tr('No punches'))}
                    </AppText>
                  </View>
                  <Chip label={tr(s.label)} tone={s.tone} />
                </Card>
              );
            })}
          </View>

          <SectionTitle title={tr('Job history')} />
          <Card style={{ gap: 12 }}>
            {(jobs.data ?? []).length === 0 && <AppText variant="caption" muted>{jobs.isLoading ? tr('Loading…') : tr('No job history yet.')}</AppText>}
            {jobs.data?.map((j, i) => (
              <View key={j.id} style={styles.job}>
                <View style={[styles.jobDot, { backgroundColor: i === 0 ? colors.primary : colors.borderStrong }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="caption" muted>
                    {j.effective_to ? `${fmt.day(j.effective_from)} ${j.effective_from.slice(0, 4)} – ${fmt.day(j.effective_to)} ${j.effective_to.slice(0, 4)}` : tr('Since {date}', { date: `${fmt.day(j.effective_from)} ${j.effective_from.slice(0, 4)}` })}
                  </AppText>
                  <AppText weight="semibold">{j.position || tr('No position')}{j.department ? <AppText muted weight="regular"> · {j.department.name}</AppText> : null}</AppText>
                  <AppText variant="caption" muted>{tr(j.role === 'admin' ? 'Admin' : j.role === 'supervisor' ? 'Supervisor' : 'Staff')}{j.shift ? ` · ${j.shift.name}` : ''}{j.status === 'inactive' ? ` · ${tr('Inactive')}` : ''}</AppText>
                  {!!j.reason && <AppText variant="caption">“{j.reason}”</AppText>}
                </View>
              </View>
            ))}
          </Card>

          <SectionTitle title={tr('Account')} />
          <Card style={{ padding: 0 }}>
            {actions.filter((a) => a.show).map((a, i) => (
              <Pressable key={a.label} onPress={a.onPress} disabled={busy} style={({ pressed }) => [styles.action, i > 0 && styles.actionBorder, pressed && { backgroundColor: colors.canvas }]}>
                <IconTile icon={a.icon} tone={a.tone} size={38} />
                <AppText weight="medium" style={{ flex: 1 }}>{a.label}</AppText>
                <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
              </Pressable>
            ))}
          </Card>
          <AppText variant="caption" muted style={{ textAlign: 'center', marginTop: 12 }}>
            {p.last_login_at ? tr('Last signed in {when}', { when: fmt.ago(p.last_login_at) }) : tr('Has not signed in yet')}
          </AppText>
        </>
      )}

      <Sheet open={!!invite} onClose={() => setInvite(null)} title={tr('Connect their phone')}>
        {invite && p && (
          <View style={{ alignItems: 'center', gap: 14 }}>
            <View style={styles.qr}><QRCode value={invite.link ?? invite.payload} size={200} color={colors.ink} backgroundColor="#fff" /></View>
            {/* Staff get the code alone: nothing to read, only scan. */}
            {p.role !== 'staff' && (
              <>
                <AppText muted style={{ textAlign: 'center' }}>{tr('Ask {name} to point their phone camera here, or tap “Scan sign-in QR” in the app. They are signed in at once, with nothing to type. The code works once, within 15 minutes.', { name: p.name })}</AppText>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Chip label={`${tr('Company')}: ${invite.company}`} tone="blue" />
                  <Chip label={`${tr('ID')}: ${invite.employee_code}`} />
                </View>
              </>
            )}
          </View>
        )}
      </Sheet>
      <Sheet open={password !== null} onClose={() => setPassword(null)} title={tr('Password reset')}>
        <View style={{ gap: 14 }}>
          <AppText muted>{tr('Give this temporary password to {name}. They will choose a new one when they sign in.', { name: p?.name ?? '' })}</AppText>
          <View style={styles.password}><AppText weight="bold" style={{ fontSize: 22, letterSpacing: 2 }} selectable>{password}</AppText></View>
          <Button title={tr('Done')} onPress={() => setPassword(null)} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 20, marginTop: 4 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' },
  details: { alignSelf: 'stretch', marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
  contact: { flexDirection: 'row', gap: 10, marginTop: 12, alignSelf: 'stretch' },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  dayDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  weekStats: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  actionBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  qr: { padding: 16, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  job: { flexDirection: 'row', gap: 10 },
  jobDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  password: { alignItems: 'center', paddingVertical: 18, borderRadius: 14, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
});
