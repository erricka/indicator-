import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Card, Chip, Field, Input, Screen, Segmented } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import type { Employee } from '@/lib/api/types';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type Department = { id: number; name: string; head: { id: number } | null };
type Created = { person: Employee; password: string | null; invite: { payload: string; link?: string; company: string; employee_code: string } | null };

/** "KH-0241", "KH-0250" → "KH-0251": the next number in the company's usual ID style. */
function nextCode(codes: string[]): string {
  const parsed = codes.map((c) => /^(.*?)(\d+)$/.exec(c)).filter((m): m is RegExpExecArray => m !== null);
  if (!parsed.length) return '';
  const counts = new Map<string, number>();
  parsed.forEach((m) => counts.set(m[1], (counts.get(m[1]) ?? 0) + 1));
  const prefix = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const same = parsed.filter((m) => m[1] === prefix);
  const width = Math.max(...same.map((m) => m[2].length));
  const max = Math.max(...same.map((m) => Number(m[2])));
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}

/**
 * HR adds a new staff member from the phone. Afterwards the screen shows a QR
 * the new person scans on the sign-in screen, and their account details.
 */
export default function NewEmployeeScreen() {
  const qc = useQueryClient();
  const { can, tenant } = useAuth();
  const { user: me } = useMe();
  const isManager = can('staff.manage');
  const departments = useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Department[] }>('/departments').then((r) => r.data) });
  const codes = useQuery({ queryKey: ['employees', 'codes'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200, status: 'active,inactive' } }).then((r) => r.data.map((e) => e.employee_code)) });
  // Supervisors may only add staff to the departments they head.
  const allowed = (departments.data ?? []).filter((d) => isManager || d.head?.id === me.id);

  const [form, setForm] = useState({ name: '', employee_code: '', phone: '', email: '', position: '', department_id: null as number | null, role: 'staff' as 'staff' | 'supervisor' });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const suggested = nextCode(codes.data ?? []);
  const code = form.employee_code.trim() || suggested;
  const department = form.department_id ?? (allowed.length === 1 ? allowed[0].id : null);

  const save = async () => {
    if (!form.name.trim() || !code) {
      setError(tr('Enter a name and an employee ID.'));
      return;
    }
    if (form.phone.replace(/\D/g, '').length < 8) {
      setError(tr("Enter the staff member's phone number."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ data: Employee; password: string | null }>('/employees', {
        method: 'POST',
        body: {
          name: form.name.trim(), employee_code: code, phone: form.phone.trim() || null, email: form.email.trim() || null,
          position: form.position.trim() || null, department_id: department, role: isManager ? form.role : 'staff',
        },
      });
      const invite = await api<Created['invite']>(`/employees/${res.data.id}/invite`).catch(() => null);
      setCreated({ person: res.data, password: res.password, invite });
      void qc.invalidateQueries({ queryKey: ['employees'] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const p = created.person;
    const company = created.invite?.company ?? tenant?.code ?? '';
    // Staff sign in only with the QR code: show the code alone, with nothing under it.
    const qrOnly = p.role === 'staff' && !!created.invite;
    const details: [string, string | null | undefined][] = [
      [tr('Name'), p.name],
      [tr('Company code'), company],
      [tr('Employee ID'), p.employee_code],
      [tr('Temporary password'), created.password],
      [tr('Department'), p.department?.name],
      [tr('Position'), p.position],
      [tr('Phone'), p.phone],
      [tr('Email'), p.email],
    ];
    const share = () =>
      void Share.share({
        message: [
          tr('Your {brand} account', { brand: 'KHCOLO Atten' }),
          ...details.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
          created.password ? tr('Change the password the first time you sign in.') : null,
        ].filter(Boolean).join('\n'),
      });
    return (
      <Screen title={tr('Staff added')} back>
        <Card style={styles.qrCard}>
          {created.invite ? (
            <View style={styles.qr}><QRCode value={created.invite.link ?? created.invite.payload} size={210} color={colors.ink} backgroundColor="#fff" /></View>
          ) : null}
          {!qrOnly && (
            <>
              <AppText variant="title" style={{ textAlign: 'center', marginTop: 12 }}>{p.name}</AppText>
              <AppText muted style={{ textAlign: 'center', marginTop: 4 }}>
                {tr('Ask {name} to point their phone camera here, or tap “Scan sign-in QR” in the app. They are signed in at once, with nothing to type. The code works once, within 15 minutes.', { name: p.name })}
              </AppText>
            </>
          )}
        </Card>

        {!qrOnly && (
          <>
            <AppText variant="label" weight="semibold" style={{ marginTop: 18, marginBottom: 8 }}>{tr('Account information')}</AppText>
            <Card style={{ paddingVertical: 4 }}>
              {details.filter(([, v]) => v).map(([k, v], i) => (
                <View key={k} style={[styles.row, i > 0 && styles.rowBorder]}>
                  <AppText muted variant="label" weight="regular">{k}</AppText>
                  <AppText weight="semibold" selectable style={k === tr('Temporary password') ? { letterSpacing: 1.5 } : undefined}>{v}</AppText>
                </View>
              ))}
            </Card>
            {created.password && <AppText variant="caption" muted style={{ marginTop: 8 }}>{tr('They will choose their own password the first time they sign in.')}</AppText>}
          </>
        )}

        <View style={{ gap: 10, marginTop: 18 }}>
          {!qrOnly && <Button title={tr('Share login details')} icon="share-outline" variant="secondary" onPress={share} />}
          <Button title={tr('Open profile')} variant="secondary" onPress={() => router.replace({ pathname: '/hr/employees/[id]', params: { id: String(p.id) } })} />
          <Button title={tr('Add another person')} icon="person-add-outline" onPress={() => { setCreated(null); setForm((f) => ({ ...f, name: '', employee_code: '', phone: '', email: '', position: '' })); }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title={tr('Add staff')} back footer={<Button title={tr('Add staff')} icon="person-add-outline" loading={busy} onPress={save} />}>
      <View style={{ gap: 14, marginTop: 4 }}>
        <Field label={tr('Full name')}>
          <Input value={form.name} onChangeText={(v) => set('name', v)} placeholder={tr('e.g. Sokha Kim')} autoCapitalize="words" />
        </Field>
        <Field label={tr('Employee ID')} hint={suggested && !form.employee_code ? tr('Leave empty to use {code}.', { code: suggested }) : undefined}>
          <Input value={form.employee_code} onChangeText={(v) => set('employee_code', v)} placeholder={suggested || 'KH-0001'} autoCapitalize="characters" autoCorrect={false} />
        </Field>
        <Field label={tr('Position')}>
          <Input value={form.position} onChangeText={(v) => set('position', v)} placeholder={tr('e.g. Sales officer')} />
        </Field>
        <Field label={tr('Phone number')} hint={tr('Required: the person’s own phone number.')}>
          <Input value={form.phone} onChangeText={(v) => set('phone', v)} placeholder="012 345 678" keyboardType="phone-pad" />
        </Field>
        <Field label={tr('Email (optional)')}>
          <Input value={form.email} onChangeText={(v) => set('email', v)} placeholder="name@company.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
        </Field>
        <Field label={tr('Department')}>
          <View style={styles.chips}>
            {allowed.map((d) => (
              <Button key={d.id} title={d.name} size="sm" variant={department === d.id ? 'primary' : 'secondary'} onPress={() => set('department_id', d.id)} />
            ))}
            {departments.isLoading && <Chip label={tr('Loading…')} />}
          </View>
        </Field>
        {isManager && (
          <Field label={tr('Role')}>
            <Segmented value={form.role} onChange={(v) => set('role', v)} items={[{ value: 'staff', label: tr('Staff') }, { value: 'supervisor', label: tr('Supervisor') }]} />
          </Field>
        )}
        <AppText variant="caption" muted>{tr('A temporary password is made for them. You will see it, with a QR code to connect their phone, on the next screen.')}</AppText>
        {error && <Banner text={error} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  qrCard: { alignItems: 'center', paddingVertical: 22, marginTop: 4 },
  qr: { padding: 14, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
