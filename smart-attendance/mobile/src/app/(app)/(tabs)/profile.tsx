import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { LanguageToggle } from '@/components/LanguageToggle';
import { AppText } from '@/components/ui/AppText';
import { appendPhotoFile, pickPhoto } from '@/components/forms/pickers';
import { Avatar, Banner, Button, Card, Chip, IconTile, Input, Screen, SectionTitle, type IconName, type Tone } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { directUploads, uploadFile } from '@/lib/api/upload';
import { errorMessage, useBalances } from '@/lib/api/queries';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';
import { confirmAction } from '@/lib/dialog';
import { tr } from '@/lib/i18n';

function Ring({ value, total, color }: { value: number; total: number; color: string }) {
  const size = 54;
  const r = 23;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={27} cy={27} r={r} stroke={colors.border} strokeWidth={5} fill="none" />
        <Circle cx={27} cy={27} r={r} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - (total ? value / total : 0))} transform="rotate(-90 27 27)" />
      </Svg>
      <AppText weight="semibold" style={{ fontSize: 14 }}>{value}</AppText>
    </View>
  );
}

export default function ProfileScreen() {
  const { user, tenant } = useMe();
  const { signOut, can, biometric, biometricEnabled, setBiometricEnabled, reload } = useAuth();
  const balances = useBalances();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photoFeedback, setPhotoFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [saved, setSaved] = useState(false);
  // Profile changes go to the API, then the signed-in profile is loaded again.
  const run = async (key: string, fn: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(key);
    setError(null);
    setSaved(false);
    if (key === 'photo') setPhotoFeedback(null);
    try {
      if (await fn() === false) return false;
      await reload();
      return true;
    } catch (e) {
      const text = errorMessage(e) ?? tr('Something went wrong. Please try again.');
      if (key === 'photo') setPhotoFeedback({ error: true, text });
      else setError(text);
      return false;
    } finally {
      setBusy(null);
    }
  };
  const changePhoto = async (source: 'camera' | 'library') => {
    const uploaded = await run('photo', async () => {
      const photo = await pickPhoto(source, { square: true });
      if (!photo) return false;
      if (directUploads()) {
        await api('/me/photo', { method: 'POST', body: { photo_key: await uploadFile('avatar', photo) } });
        return true;
      }
      const form = new FormData();
      await appendPhotoFile(form, 'photo', photo);
      await api('/me/photo', { method: 'POST', body: form });
    });
    if (uploaded) setPhotoFeedback({ error: false, text: tr('Profile photo saved.') });
  };
  const items: { icon: IconName; tone: Tone; label: string; to: string; show?: boolean }[] = [
    { icon: 'airplane-outline', tone: 'purple', label: tr('My leave'), to: '/leave' },
    { icon: 'finger-print-outline', tone: 'red', label: tr('Missed punches'), to: '/missed' },
    { icon: 'calendar-outline', tone: 'amber', label: tr('Public Holidays'), to: '/holidays' },
    { icon: 'timer-outline', tone: 'orange', label: tr('Overtime requests'), to: '/overtime' },
    { icon: 'people-outline', tone: 'green', label: tr('My team & approvals'), to: '/team', show: can('requests.approve') },
    // Staff sign in with their supervisor's QR code: they have no password.
    { icon: 'key-outline', tone: 'blue', label: tr('Change password'), to: '/password', show: user.role !== 'staff' },
  ];

  return (
    <Screen title={tr('Profile')} tabBar>
      <Card style={styles.hero}>
        <Avatar name={user.name} size={84} src={user.avatar_url} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 10 }}>
          <Pressable onPress={() => void changePhoto('camera')} style={styles.pill} accessibilityRole="button" disabled={!!busy}>
            <Ionicons name="camera-outline" size={16} color={colors.primary} /><AppText variant="caption" weight="semibold" color={colors.primary}>{tr('Take photo')}</AppText>
          </Pressable>
          <Pressable onPress={() => void changePhoto('library')} style={styles.pill} accessibilityRole="button" disabled={!!busy}>
            <Ionicons name="images-outline" size={16} color={colors.primary} /><AppText variant="caption" weight="semibold" color={colors.primary}>{busy === 'photo' ? tr('Saving…') : tr('Choose photo')}</AppText>
          </Pressable>
          {user.avatar_url && (
            <Pressable onPress={() => void run('photo', () => api('/me/photo', { method: 'DELETE' }))} style={styles.pill} accessibilityRole="button" accessibilityLabel={tr('Remove photo')} disabled={!!busy}>
              <Ionicons name="trash-outline" size={16} color={colors.textSubtle} />
            </Pressable>
          )}
        </View>
        {photoFeedback && <View style={{ alignSelf: 'stretch', marginTop: 10 }}><Banner tone={photoFeedback.error ? 'red' : 'green'} text={photoFeedback.text} /></View>}
        <AppText variant="title" style={{ marginTop: 10 }}>{user.name}</AppText>
        <AppText muted>{user.position ?? user.role}</AppText>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Chip label={user.employee_code} icon="id-card-outline" tone="blue" />
          {user.department && <Chip label={user.department.name} icon="business-outline" />}
        </View>
        <AppText variant="caption" muted style={{ marginTop: 8 }}>{tenant.name}</AppText>
      </Card>

      <SectionTitle title={tr('Contact')} />
      <Card style={{ gap: 10 }}>
        <AppText variant="caption" muted>{tr('Your name, email and position are kept by HR. Ask them if something is wrong.')}</AppText>
        <Input icon="call-outline" value={phone} onChangeText={(v) => (setPhone(v), setSaved(false))} placeholder="+855 12 345 678" keyboardType="phone-pad" textContentType="telephoneNumber" />
        {error && <Banner text={error} />}
        {saved && !error && <Banner tone="green" icon="checkmark-circle" text={tr('Phone number saved.')} />}
        <Button title={tr('Save phone number')} size="sm" variant="secondary" loading={busy === 'phone'} disabled={!!busy || phone.trim() === (user.phone ?? '')}
          onPress={() => void run('phone', () => api('/me', { method: 'PATCH', body: { phone: phone.trim() || null } })).then((ok) => setSaved(ok))} />
      </Card>

      <SectionTitle title={tr('Leave balance')} action={tr("Request")} onAction={() => router.push('/leave/new')} />
      <View style={styles.balances}>
        {balances.data?.slice(0, 4).map((b) => (
          <Card key={b.leave_type_id} style={styles.balance}>
            <Ring value={b.remaining} total={b.entitled} color={b.color ?? colors.purple} />
            <AppText variant="caption" weight="medium" style={{ marginTop: 6 }} numberOfLines={1}>{tr(b.name).replace(' leave', '')}</AppText>
            <AppText variant="caption" muted>{tr('of {n} days', { n: b.entitled })}</AppText>
          </Card>
        ))}
      </View>

      <SectionTitle title={tr('Workplace')} />
      <Card style={{ padding: 0 }}>
        {items.filter((i) => i.show !== false).map((i, idx) => (
          <Pressable key={i.label} onPress={() => router.push(i.to as never)} style={({ pressed }) => [styles.row, idx > 0 && styles.rowBorder, pressed && { backgroundColor: colors.canvas }]}>
            <IconTile icon={i.icon} tone={i.tone} size={38} />
            <AppText weight="medium" style={{ flex: 1 }}>{i.label}</AppText>
            <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
          </Pressable>
        ))}
        <View style={[styles.row, styles.rowBorder]}>
          <IconTile icon="language-outline" tone="blue" size={38} />
          <AppText weight="medium" style={{ flex: 1 }}>{tr('Language')}</AppText>
          <LanguageToggle signedIn />
        </View>
        {biometric.available && (
          <View style={[styles.row, styles.rowBorder]}>
            <IconTile icon={biometric.kind === 'face' ? 'scan-outline' : 'finger-print'} tone="gray" size={38} />
            <AppText weight="medium" style={{ flex: 1 }}>{tr('Unlock with {method}', { method: biometric.label })}</AppText>
            <Switch value={biometricEnabled} onValueChange={(v) => void setBiometricEnabled(v)} trackColor={{ true: colors.primary, false: colors.borderStrong }} />
          </View>
        )}
      </Card>

      <Pressable
        onPress={() => confirmAction(tr('Sign out?'), user.role === 'staff' ? tr('To sign in again, you will need your supervisor to show you a sign-in QR code.') : tr('You will need your password to sign in again.'), tr('Sign out'), () => void signOut(), true)}
        style={styles.signOut}>
        <Ionicons name="log-out-outline" size={20} color={colors.red} />
        <AppText weight="medium" color={colors.red}>{tr('Sign out')}</AppText>
      </Pressable>
      <AppText variant="caption" muted style={{ textAlign: 'center', marginTop: 12 }}>{tr('KHCOLO Atten · company code {code}', { code: tenant.code })}</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 20, marginTop: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: colors.primarySoft },
  balances: { flexDirection: 'row', gap: 8 },
  balance: { flex: 1, alignItems: 'center', paddingHorizontal: 6, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  signOut: { marginTop: 20, height: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.redSoft, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
