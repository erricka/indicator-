import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Button, Card, IconCircle, type IconName } from '@/components/ui/primitives';
import { ScreenShell } from '@/components/ui/ScreenShell';
import { config } from '@/config';
import { useNow } from '@/hooks/useNow';
import { useAttendance } from '@/lib/attendance/AttendanceProvider';
import { periodStats } from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { areaCenter } from '@/lib/geo/geofence';
import { addDays, formatDuration, formatLongDate, formatMonthYear, fromDateKey, toDateKey } from '@/lib/time';
import { colors, radius } from '@/theme';

const WEEK = [
  { d: 1, l: 'Mon' },
  { d: 2, l: 'Tue' },
  { d: 3, l: 'Wed' },
  { d: 4, l: 'Thu' },
  { d: 5, l: 'Fri' },
  { d: 6, l: 'Sat' },
  { d: 0, l: 'Sun' },
];

export default function ProfileScreen() {
  const { user, biometric, biometricEnabled, setBiometricEnabled, signOut } = useSession();
  const { days, todayKey } = useAttendance();
  const now = useNow(60_000);
  const [bioBusy, setBioBusy] = useState(false);
  const shift = user.shift;

  const stats = useMemo(() => {
    const keys: string[] = [];
    for (let d = new Date(now.getFullYear(), now.getMonth(), 1); toDateKey(d) <= todayKey; d = addDays(d, 1)) {
      keys.push(toDateKey(d));
    }
    return periodStats(keys, days, shift, now);
  }, [days, shift, now, todayKey]);

  const toggleBiometric = async (on: boolean) => {
    setBioBusy(true);
    const result = await setBiometricEnabled(on);
    setBioBusy(false);
    if (on && !result) Alert.alert(biometric.label, `Could not verify ${biometric.label}. It stays off.`);
  };

  const confirmSignOut = () => {
    if (Platform.OS === 'web') {
      signOut();
      return;
    }
    Alert.alert('Sign out?', 'You will need your password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  const mapProvider =
    Platform.OS === 'web'
      ? 'Schematic (web preview)'
      : Platform.OS === 'android'
        ? config.googleMaps.android
          ? 'Google Maps'
          : 'Schematic (no key)'
        : config.googleMaps.ios
          ? 'Google Maps'
          : 'Apple Maps (no iOS key)';

  return (
    <ScreenShell
      header={
        <View style={styles.header}>
          <Avatar name={user.name} size={72} ring />
          <View style={{ flex: 1 }}>
            <AppText variant="body" weight="regular" color={colors.textOnDarkMuted}>
              {user.position} · {user.department}
            </AppText>
            <AppText variant="title" weight="extrabold" color={colors.textOnDark} numberOfLines={1}>
              {user.name}
            </AppText>
            <View style={styles.idPill}>
              <Ionicons name="id-card-outline" size={13} color={colors.textOnDarkMuted} />
              <AppText variant="caption" color={colors.textOnDarkMuted}>
                {user.employeeId}
              </AppText>
            </View>
          </View>
        </View>
      }>
      <View style={{ gap: 10 }}>
        <AppText variant="heading">{formatMonthYear(now)}</AppText>
        <View style={styles.stats}>
          <Stat icon="calendar-outline" value={String(stats.presentDays)} label="Days present" />
          <Stat
            icon="alarm-outline"
            value={stats.onTimeRate == null ? '—' : `${Math.round(stats.onTimeRate * 100)}%`}
            label="On time"
          />
          <Stat
            icon="time-outline"
            value={stats.averageWorkedMinutes == null ? '—' : formatDuration(stats.averageWorkedMinutes)}
            label="Avg / day"
          />
        </View>
      </View>

      <Section title="Personal info">
        <Row icon="mail-outline" label="Email" value={user.email} />
        <Row icon="call-outline" label="Phone" value={user.phone ?? '—'} />
        <Row icon="briefcase-outline" label="Department" value={user.department} />
        <Row icon="calendar-number-outline" label="Joined" value={formatLongDate(fromDateKey(user.joinedOn))} last />
      </Section>

      <Section title="Work schedule">
        <Row icon="time-outline" label="Shift" value={`${shift.start} – ${shift.end}`} />
        <Row icon="cafe-outline" label="Break" value={`From ${shift.breakStart} · ${shift.breakMinutes} min`} />
        <Row icon="hourglass-outline" label="Grace period" value={`${shift.graceMinutes} min`} />
        <Row
          icon="briefcase-outline"
          label="Work modes"
          value={user.allowedModes.map((m) => m[0].toUpperCase() + m.slice(1)).join(' · ') || '—'}
          last
        />
        <View style={styles.days}>
          {WEEK.map(({ d, l }) => {
            const on = shift.workDays.includes(d);
            return (
              <View key={d} style={[styles.dayChip, on && styles.dayChipOn]}>
                <AppText variant="caption" weight="semibold" color={on ? '#fff' : colors.textMuted}>
                  {l}
                </AppText>
              </View>
            );
          })}
        </View>
      </Section>

      <Section title="Allowed check-in areas">
        {user.allowedAreas.length === 0 ? (
          <AppText variant="caption" muted style={{ padding: 6 }}>
            No areas assigned. Contact HR.
          </AppText>
        ) : (
          user.allowedAreas.map((area, i) => {
            const c = areaCenter(area);
            return (
              <Pressable
                key={area.id}
                onPress={() =>
                  Linking.openURL(
                    `https://www.google.com/maps/search/?api=1&query=${c.latitude},${c.longitude}`,
                  ).catch(() => undefined)
                }
                accessibilityRole="link"
                accessibilityHint="Opens in Google Maps"
                style={[styles.row, i === user.allowedAreas.length - 1 && { borderBottomWidth: 0 }]}>
                <IconCircle name={area.kind === 'circle' ? 'radio-button-on-outline' : 'shapes-outline'} size={38} />
                <View style={{ flex: 1 }}>
                  <AppText variant="label">{area.name}</AppText>
                  <AppText variant="caption" muted numberOfLines={1}>
                    {area.kind === 'circle'
                      ? `Within ${area.radiusMeters} m`
                      : `Site boundary · ${area.points.length} corners`}
                    {area.address ? ` · ${area.address}` : ''}
                  </AppText>
                </View>
                <Ionicons name="open-outline" size={18} color={colors.textMuted} />
              </Pressable>
            );
          })
        )}
      </Section>

      <Section title="Security">
        <View style={styles.row}>
          <IconCircle name={biometric.kind === 'face' ? 'scan-outline' : 'finger-print'} size={38} />
          <View style={{ flex: 1 }}>
            <AppText variant="label">Unlock with {biometric.label}</AppText>
            <AppText variant="caption" muted>
              {biometric.available ? 'Ask for biometrics when the app opens' : 'Not set up on this device'}
            </AppText>
          </View>
          <Switch
            value={biometricEnabled}
            onValueChange={toggleBiometric}
            disabled={!biometric.available || bioBusy}
            trackColor={{ true: colors.primary, false: colors.border }}
            thumbColor="#fff"
            accessibilityLabel={`Unlock with ${biometric.label}`}
          />
        </View>
        <Row
          icon="shield-checkmark-outline"
          label="Check-in"
          value={
            config.requireBiometricPunch && biometric.available ? `${biometric.label} before each punch` : 'Location only'
          }
          last
        />
      </Section>

      <Section title="App">
        <Row
          icon="server-outline"
          label="Backend"
          value={config.demoMode ? 'Demo (on this device)' : config.apiUrl.replace(/^https?:\/\//, '')}
        />
        <Row icon="map-outline" label="Maps" value={mapProvider} />
        <Row icon="locate-outline" label="Required GPS accuracy" value={`±${config.maxAccuracyMeters} m`} last />
      </Section>

      <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={confirmSignOut} />
    </ScreenShell>
  );
}

function Stat({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  return (
    <Card style={styles.stat}>
      <IconCircle name={icon} size={32} />
      <AppText variant="heading" weight="bold" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      <AppText variant="caption" muted numberOfLines={1}>
        {label}
      </AppText>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <AppText variant="heading">{title}</AppText>
      <Card style={{ paddingVertical: 4 }}>{children}</Card>
    </View>
  );
}

function Row({ icon, label, value, last }: { icon: IconName; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, last && { borderBottomWidth: 0 }]}>
      <IconCircle name={icon} size={38} />
      <AppText variant="label" weight="medium" muted style={{ width: 96 }}>
        {label}
      </AppText>
      <AppText variant="label" style={{ flex: 1, textAlign: 'right' }} numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  idPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.headerButton,
  },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, gap: 6, padding: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  days: { flexDirection: 'row', gap: 6, paddingVertical: 10, paddingHorizontal: 4 },
  dayChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radius.inner,
    backgroundColor: colors.field,
  },
  dayChipOn: { backgroundColor: colors.primary },
});
