import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AttendanceMap } from '@/components/attendance/AttendanceMap';
import { ClockText, statusTone } from '@/components/attendance/cards';
import { LocationStatus, type StatusAction } from '@/components/attendance/LocationStatus';
import { AppText } from '@/components/ui/AppText';
import { Badge, Button, Card, IconCircle } from '@/components/ui/primitives';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { config } from '@/config';
import { useNow } from '@/hooks/useNow';
import { describeError, useAttendance } from '@/lib/attendance/AttendanceProvider';
import {
  checkInStatus,
  checkOutStatus,
  dayPhase,
  workedMinutes,
  type PunchStatus,
} from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { areaCenter, validateLocation, type GeofenceResult } from '@/lib/geo/geofence';
import { useLiveLocation } from '@/lib/location/useLiveLocation';
import { formatClock, formatDuration } from '@/lib/time';
import { colors, radius } from '@/theme';

type Success = { kind: 'check_in' | 'check_out'; at: Date; status: PunchStatus; areaName: string };

const haptic = (type: 'success' | 'error') => {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(
    type === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
  ).catch(() => undefined);
};

/** Turns a failed client-side geofence check into the message shown under the button. */
function blockedReason(r: GeofenceResult): string {
  switch (r.status) {
    case 'outside':
      return `You're outside ${r.best?.area.name ?? 'the allowed area'}. Move closer and try again.`;
    case 'low_accuracy':
      return 'GPS accuracy is too low right now. Step outside or near a window and try again.';
    case 'mocked':
      return 'A simulated location was detected. Turn off mock-location apps.';
    case 'no_areas':
      return 'No work area is assigned to you yet.';
    default:
      return 'Location check failed.';
  }
}

export default function CheckInScreen() {
  const focused = useIsFocused();
  const { user } = useSession();
  const attendance = useAttendance();
  const location = useLiveLocation(focused);
  const now = useNow(15_000);
  const [busy, setBusy] = useState<'punch' | 'break' | 'demo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [recenter, setRecenter] = useState(0);

  const areas = user.allowedAreas;
  const phase = dayPhase(attendance.today);
  const opts = { maxAccuracyMeters: config.maxAccuracyMeters };
  const result = location.fix ? validateLocation(location.fix, areas, opts) : null;
  const focusArea = result?.best?.area ?? areas[0];
  const needsLocation = phase === 'not_started' || phase === 'working';

  const punch = async () => {
    setBusy('punch');
    setError(null);
    try {
      // Always take a fresh reading for the punch itself, never the map's cached one.
      const fix = await location.getFreshFix();
      const check = validateLocation(fix, areas, opts);
      if (!check.ok) {
        setError(blockedReason(check));
        haptic('error');
        return;
      }
      const isIn = phase === 'not_started';
      const day = isIn ? await attendance.checkIn(fix) : await attendance.checkOut(fix);
      const p = isIn ? day.checkIn : day.checkOut;
      if (p) {
        const at = new Date(p.at);
        setSuccess({
          kind: isIn ? 'check_in' : 'check_out',
          at,
          status: isIn ? checkInStatus(at, user.shift) : checkOutStatus(at, user.shift),
          areaName: p.areaName,
        });
      }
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
        setBusy('demo');
        try {
          await attendance.moveAreaTo?.(focusArea.id, fix);
          setRecenter((n) => n + 1);
          setError(null);
        } finally {
          setBusy(null);
        }
      },
    });
  }

  const title = { not_started: 'Check In', working: 'Check Out', on_break: 'On a Break', finished: 'All Done' }[phase];
  const locationLabel =
    result?.status === 'inside'
      ? (result.best?.area.name ?? 'Inside allowed area')
      : result?.status === 'outside'
        ? 'Outside allowed area'
        : result?.status === 'low_accuracy'
          ? 'Waiting for a precise GPS fix…'
          : result?.status === 'mocked'
            ? 'Location could not be verified'
            : 'Locating…';

  return (
    <ScreenShell
      header={
        <ScreenTitle
          eyebrow={phase === 'finished' ? 'See you tomorrow' : "Confirm you're at work"}
          title={title}
          right={<TimePill now={now} />}
        />
      }>
      <View style={styles.mapCard}>
        <AttendanceMap
          areas={areas}
          fix={location.fix}
          focusAreaId={focusArea?.id}
          inside={result?.status === 'inside' ? true : result?.status === 'outside' ? false : null}
          recenterSignal={recenter}
          insetTop={66}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.locationPill} pointerEvents="none">
          <IconCircle name="location" size={44} />
          <View style={{ flex: 1 }}>
            <AppText variant="caption" muted>
              Current Location
            </AppText>
            <AppText variant="body" weight="semibold" numberOfLines={1}>
              {locationLabel}
            </AppText>
          </View>
        </View>
        <Pressable
          onPress={() => setRecenter((n) => n + 1)}
          accessibilityRole="button"
          accessibilityLabel="Recenter map"
          style={({ pressed }) => [styles.recenter, pressed && { opacity: 0.8 }]}>
          <Ionicons name="locate" size={20} color={colors.primaryDeep} />
        </Pressable>
      </View>

      {needsLocation ? (
        <LocationStatus
          permission={location.permission}
          servicesEnabled={location.servicesEnabled}
          result={result}
          maxAccuracy={config.maxAccuracyMeters}
          locationError={location.error}
          onRequestPermission={location.requestPermission}
          onOpenSettings={location.openSettings}
          onEnableServices={location.enableServices}
          outsideActions={outsideActions}
        />
      ) : null}

      {error ? (
        <View style={styles.error} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={20} color={colors.red} />
          <AppText variant="label" weight="medium" color={colors.red} style={{ flex: 1 }}>
            {error}
          </AppText>
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        {phase === 'not_started' || phase === 'working' ? (
          <Button
            title={phase === 'not_started' ? 'Check in' : 'Check out'}
            onPress={punch}
            loading={busy === 'punch'}
            disabled={busy != null || location.permission !== 'granted' || !result?.ok}
          />
        ) : null}
        {phase === 'working' || phase === 'on_break' ? (
          <Button
            title={phase === 'on_break' ? 'End break' : 'Start break'}
            variant={phase === 'on_break' ? 'dark' : 'light'}
            icon={phase === 'on_break' ? 'play' : 'cafe-outline'}
            onPress={toggleBreak}
            loading={busy === 'break'}
            disabled={busy != null}
          />
        ) : null}
        {phase === 'finished' ? <Button title="Done for today" icon="checkmark-circle" disabled /> : null}
      </View>

      <TodaySummary now={now} />

      <SuccessModal success={success} onClose={() => setSuccess(null)} />
    </ScreenShell>
  );
}

function TimePill({ now }: { now: Date }) {
  return (
    <View style={styles.timePill} accessibilityLabel={`Current time ${formatClock(now)}`}>
      <IconCircle name="time-outline" size={36} />
      <View>
        <AppText variant="caption" muted style={{ fontSize: 11 }}>
          Current Time
        </AppText>
        <AppText variant="label" weight="bold">
          {formatClock(now)}
        </AppText>
      </View>
    </View>
  );
}

function TodaySummary({ now }: { now: Date }) {
  const { today } = useAttendance();
  if (!today?.checkIn) return null;
  const rows: [string, string][] = [
    ['Checked in', formatClock(new Date(today.checkIn.at))],
    ['Checked out', today.checkOut ? formatClock(new Date(today.checkOut.at)) : '—'],
    ['Breaks', String(today.breaks.length)],
    ['Worked', formatDuration(workedMinutes(today, now))],
  ];
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <AppText variant="label">Today</AppText>
      <View style={styles.summaryGrid}>
        {rows.map(([k, v]) => (
          <View key={k} style={styles.summaryCell}>
            <AppText variant="caption" muted>
              {k}
            </AppText>
            <AppText variant="body" weight="bold">
              {v}
            </AppText>
          </View>
        ))}
      </View>
    </Card>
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
            <AppText variant="title" style={{ textAlign: 'center' }}>
              {success.kind === 'check_in' ? 'Checked in' : 'Checked out'}
            </AppText>
            <View style={styles.modalTime}>
              <ClockText date={success.at} size="title" />
              <Badge label={success.status.label} tone={statusTone(success.status)} />
            </View>
            <AppText variant="label" weight="medium" muted style={{ textAlign: 'center' }}>
              {success.status.note}
            </AppText>
            <View style={styles.modalPlace}>
              <Ionicons name="location" size={16} color={colors.primary} />
              <AppText variant="label" weight="medium">
                {success.areaName}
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
  mapCard: {
    height: 340,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: colors.mapLand,
  },
  locationPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 999,
    padding: 6,
    paddingRight: 18,
  },
  recenter: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.redSoft,
    padding: 14,
    borderRadius: radius.inner,
  },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 999,
    padding: 5,
    paddingRight: 16,
  },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  summaryCell: { width: '50%', gap: 2 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(11,11,16,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modal: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.card,
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  successIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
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
