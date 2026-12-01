import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { LanguageToggle } from '@/components/LanguageToggle';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Card, Chip, IconTile, Screen, SectionTitle, type IconName, type Tone } from '@/components/ui/kit';
import { useBalances } from '@/lib/api/queries';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';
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
  const { signOut, can, biometric, biometricEnabled, setBiometricEnabled } = useAuth();
  const balances = useBalances();
  const items: { icon: IconName; tone: Tone; label: string; to: string; show?: boolean }[] = [
    { icon: 'airplane-outline', tone: 'purple', label: tr('My leave'), to: '/leave' },
    { icon: 'finger-print-outline', tone: 'amber', label: tr('Missed punch requests'), to: '/missed' },
    { icon: 'timer-outline', tone: 'orange', label: tr('Overtime requests'), to: '/overtime' },
    { icon: 'people-outline', tone: 'green', label: tr('My team & approvals'), to: '/team', show: can('requests.approve') },
    { icon: 'key-outline', tone: 'blue', label: tr('Change password'), to: '/password' },
  ];

  return (
    <Screen title={tr('Profile')} tabBar>
      <Card style={styles.hero}>
        <Avatar name={user.name} size={72} />
        <AppText variant="title" style={{ marginTop: 10 }}>{user.name}</AppText>
        <AppText muted>{user.position ?? user.role}</AppText>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Chip label={user.employee_code} icon="id-card-outline" tone="blue" />
          {user.department && <Chip label={user.department.name} icon="business-outline" />}
        </View>
        <AppText variant="caption" muted style={{ marginTop: 8 }}>{tenant.name}</AppText>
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
        onPress={() => Alert.alert(tr('Sign out?'), tr('You will need your password to sign in again.'), [{ text: tr('Cancel'), style: 'cancel' }, { text: tr('Sign out'), style: 'destructive', onPress: signOut }])}
        style={styles.signOut}>
        <Ionicons name="log-out-outline" size={20} color={colors.red} />
        <AppText weight="medium" color={colors.red}>{tr('Sign out')}</AppText>
      </Pressable>
      <AppText variant="caption" muted style={{ textAlign: 'center', marginTop: 12 }}>KHCOLO Atten · company code {tenant.code}</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 20, marginTop: 4 },
  balances: { flexDirection: 'row', gap: 8 },
  balance: { flex: 1, alignItems: 'center', paddingHorizontal: 6, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  signOut: { marginTop: 20, height: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.redSoft, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
