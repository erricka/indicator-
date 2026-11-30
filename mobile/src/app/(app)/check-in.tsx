import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Linking, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttendanceMap } from '@/components/attendance/AttendanceMap';
import { ClockText, statusTone } from '@/components/attendance/cards';
import { Banner, locationNotice, type StatusAction } from '@/components/attendance/LocationStatus';
import { AppText } from '@/components/ui/AppText';
import { Badge, Button, HeaderButton, IconCircle, InfoTile, Segmented, type Tone } from '@/components/ui/primitives';
import { config } from '@/config';
import { useNow } from '@/hooks/useNow';
import type { WorkMode } from '@/lib/api/types';
import { describeError, useAttendance } from '@/lib/attendance/AttendanceProvider';
import { checkInStatus, checkOutStatus, dayPhase, workedMinutes, type PunchStatus } from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { verifyIdentity } from '@/lib/auth/biometrics';
import { areaCenter, formatDistance, validatePunchLocation, type GeofenceResult } from '@/lib/geo/geofence';
import { useAddress } from '@/lib/location/useAddress';
import { useLiveLocation } from '@/lib/location/useLiveLocation';
import { formatDuration, formatFullDate } from '@/lib/time';
import { colors, radius, shadow } from '@/theme';

type Success = { kind: 'check_in' | 'check_out'; at: Date; status: PunchStatus; place: string };

const MODES: { value: WorkMode; label: string }[] = [
  { value: 'office', label: 'Office' },
  { value: 'remote', label: 'Remote' },
  { value: 'field', label: 'Field' },
];

/** A biometric check stays valid this long, so verifying then tapping the button is one flow. */
const VERIFICATION_TTL_MS = 2 * 60_000;

const haptic = (type: 'success' | 'error') => {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(
    type === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
  ).catch(() => undefined);
};

/** Short status chip on the location card. */
function zoneChip(result: GeofenceResult | null, mode: WorkMode): { label: string; tone: Tone } {
  if (!result) return { label: 'Locating', tone: 'neutral' };
  switch (result.status) {
    case 'inside':
      return { label: 'In zone', tone: 'green' };
    case 'outside':
      return { label: 'Out of zone', tone: 'red' };
    case 'unrestricted':
      return { label: mode === 'remote' ? 'Remote' : 'Field', tone: 'primary' };
    case 'low_accuracy':
      return { label: 'Weak GPS', tone: 'amber' };
    case 'mocked':
      return { label: 'Not verified', tone: 'red' };
    case 'no_areas':
      return { label: 'No office', tone: 'red' };
  }
}

export default function CheckInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { user, biometric } = useSession();
  const attendance = useAttendance();
  const location = useLiveLocation(focused);
  const now = useNow(15_000);
  const phase = dayPhase(attendance.today);

  const allowed = MODES.filter((m) => user.allowedModes.includes(m.value));
  const [mode, setMode] = useState<WorkMode>(
    attendance.today?.checkIn?.mode ?? allowed[0]?.value ?? 'office',
  );
  const [busy, setBusy] = useState<'punch' | 'break' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<number | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [recenter, setRecenter] = useState(0);

  const areas = user.allowedAreas;
  const opts = { maxAccuracyMeters: config.maxAccuracyMeters };
  const result = location.fix ? validatePunchLocation(location.fix, areas, mode, opts) : null;
  const focusArea = result?.best?.area ?? areas[0];
  const address = useAddress(location.fix, mode !== 'office');
  const chip = zoneChip(result, mode);
  const canPunch = phase === 'not_started' || phase === 'working';

  const needsBiometric = config.requireBiometricPunch && biometric.available;
  const verified = verifiedAt != null && now.getTime() - verifiedAt < VERIFICATION_TTL_MS;

  const verify = async (reason: string) => {
    const at = await verifyIdentity(reason);
    if (at != null) setVerifiedAt(at);
    return at != null;
  };

  const punch = async () => {
    const isIn = phase === 'not_started';
    setBusy('punch');
    setError(null);
    try {
      let method: 'biometric' | 'none' = 'none';
      if (needsBiometric) {
        if (!verified && !(await verify(`Confirm it's you to ${isIn ? 'check in' : 'check out'}`))) {
          setError(`${biometric.label} was not confirmed. Try again.`);
          haptic('error');
          return;
        }
        method = 'biometric';
      }
      // Always take a fresh reading for the punch itself, never the map's live one.
      const fix = await location.getFreshFix();
      const check = validatePunchLocation(fix, areas, mode, opts);
      if (!check.ok) {
        setError(locationNotice({ ...noticeProps, result: check })?.text ?? 'Location check failed.');
        haptic('error');
        return;
      }
      const request = { location: fix, mode, verification: method };
      const day = isIn ? await attendance.checkIn(request) : await attendance.checkOut(request);
      const p = isIn ? day.checkIn : day.checkOut;
      if (p) {
        const at = new Date(p.at);
        setSuccess({
          kind: isIn ? 'check_in' : 'check_out',
          at,
          status: isIn ? checkInStatus(at, user.shift) : checkOutStatus(at, user.shift),
          place: p.areaName,
        });
      }
      setVerifiedAt(null); // one verification per punch
      haptic('success');
    } catch (e) {
      setError(describeError(e));
      haptic('error');
    } finally {
      setBusy(null);
    }
  };

  const toggleBreak = async () => {
    setBusy('break');
    setError(null);
    try {
      if (phase === 'on_break') await attendance.endBreak();
      else await attendance.startBreak();
      haptic('success');
    } catch (e) {
      setError(describeError(e));
      haptic('error');
    } finally {
      setBusy(null);
    }
  };

  const outsideActions: StatusAction[] = [];
  if (focusArea) {
    const c = areaCenter(focusArea);
    outsideActions.push({
      label: 'Directions',
      onPress: () =>
        Linking.openURL(
          `https://www.google.com/maps/dir/?api=1&destination=${c.latitude},${c.longitude}&travelmode=walking`,
        ).catch(() => undefined),
    });
  }
  if (config.demoMode && attendance.moveAreaTo && location.fix && focusArea) {
    const fix = location.fix;
    outsideActions.push({
      label: `Demo: move ${focusArea.kind === 'circle' ? 'office' : 'area'} here`,
      onPress: async () => {
        await attendance.moveAreaTo?.(focusArea.id, fix);
        setRecenter((n) => n + 1);
        setError(null);
      },
    });
  }

  const noticeProps = {
    mode,
    permission: location.permission,
    servicesEnabled: location.servicesEnabled,
    result,
    maxAccuracy: config.maxAccuracyMeters,
    onRequestPermission: location.requestPermission,
    onOpenSettings: location.openSettings,
    onEnableServices: location.enableServices,
    outsideActions,
  };
  const notice = canPunch ? locationNotice(noticeProps) : null;

  const placeName =
    mode === 'office'
      ? (result?.best?.area.name ?? focusArea?.name ?? 'Locating…')
      : (address ?? (location.fix ? `${mode === 'remote' ? 'Remote' : 'Field'} · current position` : 'Locating…'));

  let distance = '—';
  let distanceColor: string | undefined;
  if (result?.best) {
    if (mode === 'office' && result.status === 'outside') {
      distance = `${formatDistance(result.best.distanceToEdge)} outside`;
      distanceColor = colors.red;
    } else if (mode === 'office') {
      distance = `${formatDistance(result.best.distanceToCenter)} away`;
    } else {
      distance = `${formatDistance(result.best.distanceToCenter)} to office`;
    }
  }

  const title = { not_started: 'Check In', working: 'Check Out', on_break: 'On Break', finished: 'All Done' }[phase];
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.mapArea}>
        <AttendanceMap
          areas={areas}
          fix={location.fix}
          focusAreaId={focusArea?.id}
          inside={result?.status === 'inside' ? true : result?.status === 'outside' ? false : null}
          recenterSignal={recenter}
          insetTop={insets.top + 150}
          insetBottom={40}
          style={StyleSheet.absoluteFill}
        />

        <View style={[styles.topBar, { top: insets.top + 10 }]}>
          <HeaderButton icon="chevron-back" label="Back" onPress={back} color={colors.ink} />
          <View style={styles.titlePill}>
            <AppText variant="body" weight="extrabold" color="#fff" style={{ fontSize: 17 }}>
              {title}
            </AppText>
          </View>
          <HeaderButton icon="locate-outline" label="Recenter map" onPress={() => setRecenter((n) => n + 1)} color={colors.ink} />
        </View>

        <View style={[styles.locationCard, { top: insets.top + 70 }]} pointerEvents="none">
          <IconCircle name="location" size={42} />
          <View style={{ flex: 1 }}>
            <AppText variant="body" weight="regular" muted style={{ fontSize: 13 }}>
              Current Location
            </AppText>
            <AppText variant="body" weight="bold" numberOfLines={1} style={{ fontSize: 15 }}>
              {placeName}
            </AppText>
          </View>
          <Badge label={chip.label} tone={chip.tone} variant="soft" />
        </View>
      </View>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.handle} />
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
          <View>
            <AppText variant="body" weight="regular" muted style={{ fontSize: 14.5 }}>
              {formatFullDate(now)}
            </AppText>
            <View style={styles.clockRow}>
              <ClockText date={now} size="hero" />
              <View style={{ alignItems: 'flex-end' }}>
                <AppText variant="body" weight="regular" muted style={{ fontSize: 14 }}>
                  Shift
                </AppText>
                <AppText variant="heading" weight="extrabold" style={{ fontSize: 17.5, lineHeight: 23 }}>
                  {user.shift.start} – {user.shift.end}
                </AppText>
              </View>
            </View>
          </View>

          {canPunch ? (
            <Segmented
              options={MODES.map((m) => ({ ...m, disabled: !user.allowedModes.includes(m.value) }))}
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError(null);
              }}
              disabled={busy != null}
            />
          ) : null}

          <View style={styles.tiles}>
            <InfoTile icon="location-outline" label="Distance" value={distance} valueColor={distanceColor} />
            {needsBiometric ? (
              <InfoTile
                icon={biometric.kind === 'face' ? 'scan-outline' : 'finger-print'}
                label={biometric.label}
                value={verified ? 'Verified' : busy === 'verify' ? 'Checking…' : 'Tap to verify'}
                valueColor={verified ? colors.text : colors.primary}
                onPress={
                  verified || !canPunch
                    ? undefined
                    : async () => {
                        setBusy('verify');
                        await verify('Confirm your identity');
                        setBusy(null);
                      }
                }
              />
            ) : (
              <InfoTile icon="shield-checkmark-outline" label="Identity" value="Signed in" />
            )}
          </View>

          {notice ? <Banner notice={notice} /> : null}
          {error ? <Banner notice={{ tone: 'red', icon: 'alert-circle', text: error }} /> : null}

          {phase === 'not_started' ? (
            <Button
              title="Check in"
              icon="checkmark"
              onPress={punch}
              loading={busy === 'punch'}
              disabled={busy != null || !result?.ok}
            />
          ) : null}
          {phase === 'working' ? (
            <View style={styles.buttonRow}>
              <Button
                title="Break"
                icon="cafe-outline"
                variant="light"
                onPress={toggleBreak}
                loading={busy === 'break'}
                disabled={busy != null}
                style={{ flex: 1 }}
              />
              <Button
                title="Check out"
                icon="checkmark"
                onPress={punch}
                loading={busy === 'punch'}
                disabled={busy != null || !result?.ok}
                style={{ flex: 1.6 }}
              />
            </View>
          ) : null}
          {phase === 'on_break' ? (
            <Button title="End break" icon="play" onPress={toggleBreak} loading={busy === 'break'} disabled={busy != null} />
          ) : null}
          {phase === 'finished' ? (
            <Button
              title={`Done · ${formatDuration(workedMinutes(attendance.today, now))} worked`}
              icon="checkmark-done"
              disabled
            />
          ) : null}
        </ScrollView>
      </View>

      <SuccessModal success={success} onClose={() => setSuccess(null)} />
    </View>
  );
}

function SuccessModal({ success, onClose }: { success: Success | null; onClose: () => void }) {
  return (
    <Modal visible={success != null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {success ? (
          <View style={styles.modal} accessibilityViewIsModal>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={38} color="#fff" />
            </View>
            <AppText variant="title" weight="extrabold" style={{ textAlign: 'center' }}>
              {success.kind === 'check_in' ? 'Checked in' : 'Checked out'}
            </AppText>
            <View style={styles.modalTime}>
              <ClockText date={success.at} fontSize={30} />
              <Badge label={success.status.label} tone={statusTone(success.status)} />
            </View>
            <AppText variant="body" weight="medium" muted style={{ textAlign: 'center' }}>
              {success.status.note}
            </AppText>
            <View style={styles.modalPlace}>
              <Ionicons name="location" size={17} color={colors.primary} />
              <AppText variant="body" weight="semibold">
                {success.place}
              </AppText>
            </View>
            <Button title="Done" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 8 }} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  mapArea: { flex: 1, minHeight: 280, backgroundColor: colors.mapLand },
  topBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titlePill: {
    height: 47,
    paddingHorizontal: 26,
    borderRadius: 24,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 28,
    padding: 10,
    paddingRight: 14,
    ...shadow.floating,
    shadowOpacity: 0.12,
  },
  sheet: {
    marginTop: -40,
    marginHorizontal: 8,
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.sheet + 4,
    borderTopRightRadius: radius.sheet + 4,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '64%',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 12 },
  clockRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  tiles: { flexDirection: 'row', gap: 10 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(14,15,19,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modal: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.card,
    borderRadius: 30,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  successIcon: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    borderWidth: 8,
    borderColor: colors.primarySoft,
  },
  modalTime: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalPlace: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
