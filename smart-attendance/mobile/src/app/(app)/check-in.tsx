import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttendanceMap } from '@/components/attendance/AttendanceMap';
import { LocationHelpSheet } from '@/components/LocationHelpSheet';
import { appendPhotoFile, pickPhoto, type Photo } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Input, Segmented, Sheet } from '@/components/ui/kit';
import { useNow } from '@/hooks/useNow';
import { api, ApiError } from '@/lib/api/client';
import { directUploads, uploadFile } from '@/lib/api/upload';
import { errorMessage, keys, useToday } from '@/lib/api/queries';
import type { AllowedArea, Today, WorkMode } from '@/lib/api/types';
import { checkinRule, minutesUntil } from '@/lib/attendance';
import { confirmAction, showMessage } from '@/lib/dialog';
import { fmt } from '@/lib/format';
import { formatDistance, measureAll } from '@/lib/geo/geofence';
import { useLiveLocation } from '@/lib/location/useLiveLocation';
import { scanBus } from '@/lib/scan';
import { colors, shadow } from '@/theme';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { useAuth } from '@/lib/auth/AuthProvider';
import { verifyIdentity } from '@/lib/auth/biometrics';
import { config } from '@/config';

/** A Face ID / fingerprint check counts for this long before the punch. */
const BIOMETRIC_VALID_MS = 2 * 60_000;
/** One-tap reasons on the "Why are you late?" popup (English keys, shown translated). */
const LATE_REASONS = ['Traffic', 'Rain', 'Sick', 'Family matter', 'Vehicle problem'] as const;

function toAreas(today: Today): AllowedArea[] {
  return today.locations.flatMap((l): AllowedArea[] => {
    if (l.kind === 'polygon' && l.polygon?.length) return [{ id: String(l.id), name: l.name, address: l.address ?? undefined, kind: 'polygon', points: l.polygon }];
    if (l.latitude == null || l.longitude == null) return [];
    return [{ id: String(l.id), name: l.name, address: l.address ?? undefined, kind: 'circle', center: { latitude: l.latitude, longitude: l.longitude }, radiusMeters: l.radius_meters }];
  });
}

export default function CheckInScreen() {
  return <CheckInFlow />;
}

function CheckInFlow() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const today = useToday();
  const now = useNow(1_000);
  const loc = useLiveLocation(true);
  const [selectedMode, setMode] = useState<WorkMode | null>(null);
  const [selfie, setSelfie] = useState<Photo | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [lateNote, setLateNote] = useState({ key: '', text: '' });
  const [busy, setBusy] = useState(false);
  const punching = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutToConfirm, setCheckoutToConfirm] = useState<string | null>(null);
  const [done, setDone] = useState<{ type: 'in' | 'out'; at: string; status: string; offset: number; site: string | null } | null>(null);
  const [recenter, setRecenter] = useState(0);
  const [askWhyLate, setAskWhyLate] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(360);
  const [verifiedAt, setVerifiedAt] = useState<number | null>(null);
  // Browsers: where to allow location once it is blocked.
  const [locationHelp, setLocationHelp] = useState(false);
  const { biometric } = useAuth();

  useEffect(() => scanBus.listen((v) => setQr(v)), []);

  const t = today.data;
  const next = t?.next ?? null;
  const actionKey = next ? `${t?.date}:${next.timetable_id}:${next.type}` : null;
  const areas = useMemo(() => (t ? toAreas(t) : []), [t]);
  const nearest = loc.fix && areas.length ? measureAll(loc.fix, areas)[0] : null;
  const inside = nearest ? nearest.inside : null;
  const allowedModes: WorkMode[] = t?.rules.allowed_modes ?? ['office'];
  const assignedMode = t?.rules.assigned_mode ?? null;
  const fallbackMode = selectedMode && allowedModes.includes(selectedMode) ? selectedMode : allowedModes[0] ?? 'office';
  const mode = assignedMode ?? fallbackMode;
  const reason = lateNote.key === actionKey ? lateNote.text : '';
  const reasonRequired = next?.requires_reason === true;
  const confirmOut = next?.type === 'out' && next.open && checkoutToConfirm !== null && checkoutToConfirm === actionKey && (!reasonRequired || !!reason.trim());
  const assignedOffice = assignedMode === 'office';
  const onSiteRequired = mode === 'office';
  const rule = checkinRule(assignedOffice ? { verification: 'gps' } : t?.rules);
  const isOut = next?.type === 'out';
  const waitMin = next && !next.open ? minutesUntil(next.opens_at, now) : 0;
  // Without GPS, companies that accept the office network still let people check in.
  const locationOff = loc.permission === 'denied' || loc.permission === 'blocked' || (loc.fix === null && loc.error !== null);
  const networkCheckIn = onSiteRequired && locationOff && rule.networkAlone;
  // A QR scan can stand in for GPS where the company allows it; otherwise the punch carries a GPS reading.
  const needsGps = !onSiteRequired || (rule.methods.includes('gps') && !(qr && rule.qrAlternative));

  /** How to switch location back on once the phone no longer shows the prompt. */
  const askToOpenSettings = () => Platform.OS === 'web' ? setLocationHelp(true) : confirmAction(
    tr('Location Access Required'),
    Platform.OS === 'ios'
      ? tr('Location access is off for KHCOLO Attendance. Open Settings, tap Location and choose "While Using the App", then come back to clock in.')
      : tr('Location access is off for KHCOLO Attendance. Open Settings, tap Permissions, then Location, and choose "Allow only while using the app", then come back to clock in.'),
    tr('Open Settings'),
    loc.openSettings,
  );

  /**
   * Explains why location is needed and shows the phone's own prompt; points to
   * Settings when the prompt can no longer be shown, and asks to turn GPS on.
   * Resolves true only when location can be read now; `then` runs once it is allowed.
   */
  const askForLocation = async (then?: () => void): Promise<boolean> => {
    const permission = await loc.refreshPermission();
    if (permission === 'granted') {
      if (await loc.checkServices()) return true;
      confirmAction(tr('Location is turned off'), tr('Turn on Location (GPS) on your phone to clock in, then try again.'), tr('Turn on'), () => void loc.enableServices());
      return false;
    }
    if (permission === 'blocked') {
      askToOpenSettings();
      return false;
    }
    confirmAction(
      tr('Location Access Required'),
      tr('KHCOLO Attendance needs your location to record your clock-in accurately and verify your workplace attendance. Please allow location access to continue.'),
      tr('Allow Location'),
      () => void loc.requestPermission().then(async (next) => {
        if (next === 'granted') {
          if (await loc.checkServices()) then?.();
          else confirmAction(tr('Location is turned off'), tr('Turn on Location (GPS) on your phone to clock in, then try again.'), tr('Turn on'), () => void loc.enableServices());
        } else if (next === 'blocked') {
          askToOpenSettings();
        } else {
          showMessage(tr('Location is needed to clock in'), tr('You did not allow location, so you cannot clock in. Tap the button again to allow it.'));
        }
      }),
    );
    return false;
  };

  // Opening the clock-in screen without location access shows the popup straight
  // away (once per visit), instead of waiting for the clock-in button.
  const askedOnOpen = useRef(false);
  useEffect(() => {
    if (askedOnOpen.current || loc.permission === 'checking' || !t) return;
    if (loc.permission === 'granted' || !next) {
      askedOnOpen.current = true;
      return;
    }
    // Once the screen has drawn. Blocked: the phone's settings, or in a browser the steps to allow it there.
    const timer = setTimeout(() => {
      askedOnOpen.current = true;
      void askForLocation();
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when both the permission and the shift are known
  }, [loc.permission, t]);

  const punch = async () => {
    if (!t || !next?.open || (reasonRequired && !reason.trim()) || punching.current) return;
    punching.current = true;
    setBusy(true);
    setError(null);
    try {
      const fix = needsGps ? await loc.getFreshFix(t.rules.max_gps_accuracy_meters).catch(() => null) : loc.fix;
      // No reading in time: never send a punch without one, unless the office network is enough.
      if (needsGps && !fix && !(onSiteRequired && rule.networkAlone)) throw new Error(tr('Could not get a GPS fix. Move to an open area and try again.'));
      const fields: Record<string, string | number | boolean | null | undefined> = {
        mode, note: reasonRequired ? reason.trim() : undefined, latitude: fix?.latitude, longitude: fix?.longitude, accuracy: fix?.accuracy, mocked: fix?.mocked ?? false, timestamp: fix?.timestamp,
        expected_type: next.type, expected_timetable_id: next.timetable_id ?? undefined, qr: qr ?? undefined, device: `${Device.modelName ?? Platform.OS}`,
      };
      let body: FormData | Record<string, unknown>;
      if (selfie && directUploads()) {
        body = { ...fields, selfie_key: await uploadFile('selfie', selfie) };
      } else if (selfie) {
        const form = new FormData();
        Object.entries(fields).forEach(([k, v]) => v !== undefined && v !== null && form.append(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v)));
        await appendPhotoFile(form, 'selfie', selfie);
        body = form;
      } else {
        body = fields;
      }
      const res = await api<{ punch: { type: 'in' | 'out'; at: string; status: string; offset_minutes: number; session: string | null; location: string | null }; today: Today }>('/attendance/punch', { method: 'POST', body });
      await qc.cancelQueries({ queryKey: keys.today });
      qc.setQueryData(keys.today, res.today);
      qc.invalidateQueries({ queryKey: ['history'] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setCheckoutToConfirm(null);
      setDone({ type: res.punch.type, at: res.punch.at, status: res.punch.status, offset: res.punch.offset_minutes, site: res.punch.location });
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setCheckoutToConfirm(null);
      if (e instanceof ApiError && (e.status === 409 || e.code === 'LATE_REASON_REQUIRED' || e.code === 'MODE_NOT_ALLOWED')) void today.refetch();
      setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
    } finally {
      punching.current = false;
      setBusy(false);
    }
  };

  const bioRequired = config.requireBiometricPunch && biometric.available;
  const bioFresh = verifiedAt !== null && now.getTime() - verifiedAt < BIOMETRIC_VALID_MS;
  const verify = async () => {
    const at = await verifyIdentity(tr('Confirm it is you to clock in or out'));
    setVerifiedAt(at);
    if (!at) setError(tr("{method} didn't match. Try again.", { method: biometric.label }));
    else setError(null);
    return at;
  };
  const proceed = () => {
    if (isOut) setCheckoutToConfirm(actionKey);
    else void punch();
  };
  const onMain = async (): Promise<void> => {
    // Location first: explained, then the phone's own prompt. Without it there is no punch.
    if (needsGps && !networkCheckIn && !(await askForLocation(() => void onMain()))) return;
    if (bioRequired && !bioFresh && !(await verify())) return;
    // Late: ask why first. The reason goes with the punch and to the supervisor.
    if (reasonRequired && !reason.trim()) {
      setAskWhyLate(true);
      return;
    }
    proceed();
  };
  const lateMinutes = next?.late_minutes ?? 0;
  const setReason = (value: string) => setLateNote({ key: actionKey ?? '', text: value });

  const locationBlocked = loc.permission === 'denied' || loc.permission === 'blocked';
  const placeName = networkCheckIn
    ? tr('Office network')
    : locationBlocked
      ? tr('Location is off')
      : !loc.fix
        ? tr('Finding your location…')
        : onSiteRequired
          ? nearest?.area.name ?? tr('No work site set')
          : tr(mode === 'remote' ? 'Working remotely' : 'Working in the field');
  const zoneChip = networkCheckIn
    ? { text: tr('Wi-Fi'), color: colors.green, bg: colors.greenSoft }
    : !onSiteRequired
      ? { text: tr(mode === 'remote' ? 'Remote' : 'Field'), color: colors.primary, bg: colors.primarySoft }
      : inside === true
        ? { text: tr('In zone'), color: colors.green, bg: colors.greenSoft }
        : inside === false
          ? { text: tr('Outside zone'), color: colors.red, bg: colors.redSoft }
          : null;

  // One short line about what is stopping the button, if anything.
  const notice: { text: string; tone: 'info' | 'warn' | 'bad' } | null = !t
    ? { text: tr('Loading your shift…'), tone: 'info' }
    : !next
      ? { text: tr('All sessions are complete. See you next shift!'), tone: 'info' }
      : networkCheckIn
        ? { text: tr("Location is off, so the office Wi-Fi confirms you're at work."), tone: 'info' }
        : locationBlocked
          ? { text: loc.settingsHelp ?? tr('Location is off. Turn it on to clock in.'), tone: 'bad' }
          : !loc.fix && loc.error
            ? { text: loc.error, tone: 'warn' }
            : onSiteRequired && inside === false && nearest
              ? {
                  text: tr('You are {d} outside {site}.', { d: formatDistance(nearest.distanceToEdge), site: nearest.area.name }) + ' ' +
                    (rule.networkAlone && rule.qrAlternative ? tr('Move closer to the work area, connect to the office Wi-Fi, or scan the site QR.')
                      : rule.networkAlone ? tr('Move closer to the work area, or connect to the office Wi-Fi.')
                      : rule.qrAlternative ? tr('Move closer to the work area, or scan the site QR.')
                      : tr('Move closer to the work area to clock in.')),
                  tone: 'bad',
                }
              : !next.open
                ? { text: tr('Clock-in opens at {time} ({n} min).', { time: next.opens_at ? fmt.clock(next.opens_at) : '', n: waitMin }), tone: 'warn' }
                : null;
  const noticeColors = notice?.tone === 'bad' ? [colors.redSoft, colors.red] : notice?.tone === 'warn' ? [colors.amberSoft, colors.amber] : [colors.primarySoft, colors.primary];

  const clock = fmt.clockParts(now);
  const shift = t?.sessions.length ? `${t.sessions[0].start.slice(0, 5)} – ${t.sessions[t.sessions.length - 1].end.slice(0, 5)}` : '—';
  const awayFromOffice = nearest ? formatDistance(nearest.distanceToCenter) : null;
  const buttonDisabled = !next?.open || (t?.rules.require_selfie && !selfie) || (onSiteRequired && rule.qrRequired && !qr);
  const cardTop = insets.top + 12 + 52 + 14;

  return (
    <View style={{ flex: 1, backgroundColor: colors.mapLand }}>
      <AttendanceMap areas={areas} fix={loc.fix} inside={inside} focusAreaId={nearest?.area.id} recenterSignal={recenter} insetTop={cardTop + 84} insetBottom={sheetHeight} style={StyleSheet.absoluteFill} />

      <View style={[styles.topBar, { top: insets.top + 12 }]}>
        <Pressable onPress={() => goBack()} style={styles.round} accessibilityLabel={tr('Back')}><Ionicons name="chevron-back" size={24} color="#fff" /></Pressable>
        <View style={styles.pill}><AppText weight="semibold" color="#fff" style={{ fontSize: 17 }} numberOfLines={1}>{tr(isOut ? 'Check Out' : 'Check In')}</AppText></View>
        <Pressable onPress={() => { setRecenter((n) => n + 1); if (locationBlocked || loc.error) void loc.requestPermission(); }} style={styles.round} accessibilityLabel={tr('Re-centre map')}><Ionicons name="locate" size={22} color="#fff" /></Pressable>
      </View>

      <View style={[styles.placeCard, { top: cardTop }]}>
        <View style={styles.placeIcon}><Ionicons name="location" size={20} color={colors.primary} /></View>
        <View style={{ flex: 1 }}>
          <AppText variant="caption" muted>{tr('Current Location')}</AppText>
          <AppText weight="semibold" style={{ fontSize: 16 }} numberOfLines={1}>{placeName}</AppText>
        </View>
        {zoneChip && <View style={[styles.zoneChip, { backgroundColor: zoneChip.bg }]}><AppText variant="caption" weight="semibold" color={zoneChip.color}>{zoneChip.text}</AppText></View>}
      </View>

      <View style={[styles.sheet, { maxHeight: height - cardTop - 90 }]} onLayout={(e) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}>
        <View style={styles.grabber} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View>
              <AppText muted style={{ fontSize: 14 }}>{fmt.today(now)}</AppText>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                <AppText weight="bold" style={styles.bigClock}>{clock.time}</AppText>
                <AppText weight="medium" style={{ fontSize: 18 }}>{clock.period}</AppText>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end', paddingBottom: 6 }}>
              <AppText variant="label" muted weight="regular">{tr('Shift')}</AppText>
              <AppText weight="semibold" style={{ fontSize: 16 }}>{shift}</AppText>
            </View>
          </View>

          {notice && (
            <View style={[styles.notice, { backgroundColor: noticeColors[0] }]}>
              <AppText variant="label" weight="regular" color={noticeColors[1]}>{notice.text}</AppText>
              {loc.permission === 'undetermined' && <Button title={tr('Allow Location')} variant="secondary" icon="navigate-outline" onPress={() => void askForLocation()} style={{ marginTop: 8 }} />}
              {locationBlocked && !networkCheckIn && (
                <Button title={tr(Platform.OS === 'web' ? 'How to allow location' : 'Open location settings')} variant="secondary" icon="navigate-outline" onPress={askToOpenSettings} style={{ marginTop: 8 }} />
              )}
            </View>
          )}

          {next && !assignedMode && allowedModes.length > 1 && (
            <View style={{ marginTop: 14 }}>
              <Segmented value={mode} onChange={setMode} items={allowedModes.map((m) => ({ value: m, label: m === 'office' ? tr('Office') : m === 'remote' ? tr('Remote') : tr('Field') }))} />
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <View style={styles.infoCard}>
              <Ionicons name="location-outline" size={22} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <AppText variant="caption" muted>{tr('Distance')}</AppText>
                <AppText weight="semibold" numberOfLines={1}>{awayFromOffice ? tr('{d} away', { d: awayFromOffice }) : '—'}</AppText>
              </View>
            </View>
            {biometric.available ? (
              <Pressable style={styles.infoCard} onPress={() => void verify()} accessibilityRole="button">
                <Ionicons name={biometric.kind === 'face' ? 'scan-outline' : 'finger-print'} size={22} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" muted numberOfLines={1}>{biometric.label}</AppText>
                  <AppText weight="semibold" numberOfLines={1} color={bioFresh ? colors.green : colors.text}>{bioFresh ? tr('Verified') : tr(bioRequired ? 'Required' : 'Tap to verify')}</AppText>
                </View>
              </Pressable>
            ) : (
              <View style={styles.infoCard}>
                <Ionicons name="navigate-outline" size={22} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" muted>{tr('GPS accuracy')}</AppText>
                  <AppText weight="semibold" numberOfLines={1}>{loc.fix?.accuracy ? `±${Math.round(loc.fix.accuracy)} m` : '—'}</AppText>
                </View>
              </View>
            )}
          </View>

          {next && (t?.rules.require_selfie || (onSiteRequired && rule.qrOffered)) && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              {t?.rules.require_selfie && (
                <Pressable onPress={async () => setSelfie(await pickPhoto('camera'))} style={[styles.extra, selfie && { borderColor: colors.green, backgroundColor: colors.greenSoft }]}>
                  {selfie ? <Image source={{ uri: selfie.uri }} style={{ width: 24, height: 24, borderRadius: 12 }} /> : <Ionicons name="camera-outline" size={18} color={colors.primary} />}
                  <AppText variant="label" color={selfie ? colors.green : colors.primary}>{selfie ? tr('Selfie ready') : tr('Take selfie')}</AppText>
                </Pressable>
              )}
              {onSiteRequired && rule.qrOffered && (
                <Pressable onPress={() => router.push({ pathname: '/scan', params: { purpose: 'site' } })} style={[styles.extra, qr && { borderColor: colors.green, backgroundColor: colors.greenSoft }]}>
                  <Ionicons name={qr ? 'checkmark-circle' : 'qr-code-outline'} size={18} color={qr ? colors.green : colors.primary} />
                  <AppText variant="label" color={qr ? colors.green : colors.primary}>{qr ? tr('QR scanned') : tr('Scan site QR')}</AppText>
                </Pressable>
              )}
            </View>
          )}
          {error && <View style={{ marginTop: 12 }}><Banner text={error} /></View>}

          {next ? (
            <Pressable
              accessibilityRole="button"
              disabled={!!buttonDisabled || busy}
              onPress={() => void onMain()}
              style={({ pressed }) => [styles.mainButton, (buttonDisabled || busy) && { opacity: 0.4 }, pressed && { opacity: 0.85 }]}>
              {busy && !confirmOut ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name={isOut ? 'exit-outline' : 'checkmark'} size={22} color="#fff" />
                  <AppText weight="semibold" color="#fff" style={{ fontSize: 18 }}>
                    {isOut ? tr('Check out') : next.open ? tr('Check in') : tr('Check in from {time}', { time: next.opens_at ? fmt.clock(next.opens_at) : '' })}
                  </AppText>
                </>
              )}
            </Pressable>
          ) : (
            <Button title={tr('Back to home')} variant="secondary" onPress={() => goBack()} style={{ marginTop: 16 }} />
          )}
          <Pressable onPress={() => router.push('/missed/new')} hitSlop={8} style={styles.missedLink} accessibilityRole="link">
            <Ionicons name="finger-print-outline" size={16} color={colors.primary} />
            <AppText variant="label" weight="medium" color={colors.primary}>{tr('Forgot to clock in or out? Report a missed punch')}</AppText>
          </Pressable>
        </ScrollView>
      </View>

      <Sheet open={askWhyLate && reasonRequired} onClose={() => setAskWhyLate(false)} title={tr('Why are you late?')}>
        <View style={{ gap: 14 }}>
          <View style={styles.lateBadge}>
            <Ionicons name="time-outline" size={20} color={colors.red} />
            <AppText weight="medium" color={colors.red} style={{ flex: 1 }}>
              {lateMinutes > 0 ? tr('You are {n} min late. Your supervisor will be notified.', { n: lateMinutes }) : tr('This session has already closed. Your supervisor will be notified.')}
            </AppText>
          </View>
          <View style={styles.reasons}>
            {LATE_REASONS.map((r) => {
              const on = reason === tr(r);
              return (
                <Pressable key={r} onPress={() => setReason(tr(r))} style={[styles.reasonChip, on && styles.reasonChipOn]}>
                  <AppText variant="label" weight="medium" color={on ? '#fff' : colors.text}>{tr(r)}</AppText>
                </Pressable>
              );
            })}
          </View>
          <Input value={reason} onChangeText={setReason} placeholder={tr('Or write your reason')} maxLength={250} multiline />
          <Button
            title={isOut ? tr('Send and check out') : tr('Send and check in')}
            icon="send"
            disabled={!reason.trim()}
            loading={busy}
            onPress={() => {
              setAskWhyLate(false);
              proceed();
            }}
          />
        </View>
      </Sheet>

      <Sheet open={confirmOut} onClose={() => setCheckoutToConfirm(null)}>
        <View style={{ alignItems: 'center' }}>
          <Ionicons name="exit-outline" size={26} color={colors.primary} />
          <AppText variant="heading" style={{ marginTop: 6 }}>{tr('Confirm Clock Out')}</AppText>
        </View>
        <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 16, marginHorizontal: -20 }} />
        <AppText style={{ textAlign: 'center' }}>{tr('Are you sure you want to clock out?')}</AppText>
        <View style={styles.worked}>
          <AppText variant="label" muted weight="regular" style={{ textAlign: 'center' }}>
            {tr('Worked Hours: You have worked for')} <AppText variant="label" weight="semibold">{fmt.long(t?.worked_minutes ?? 0)}</AppText> {tr('today.')}
          </AppText>
        </View>
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <Button title={tr('Yes, Clock Out')} onPress={punch} loading={busy} style={{ flex: 1 }} />
          <Button title={tr('Cancel')} variant="secondary" onPress={() => setCheckoutToConfirm(null)} style={{ flex: 1 }} />
        </View>
      </Sheet>

      <Sheet open={!!done} onClose={() => goBack()}>
        {done && (
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View style={[styles.success, { backgroundColor: done.status === 'late' || done.status === 'early' ? colors.amberSoft : colors.greenSoft }]}>
              <Ionicons name="checkmark" size={36} color={done.status === 'late' || done.status === 'early' ? colors.amber : colors.green} />
            </View>
            <AppText variant="title">{done.type === 'in' ? tr('Clocked in') : tr('Clocked out')} at {fmt.clock(done.at)}</AppText>
            <AppText muted style={{ textAlign: 'center' }}>
              {done.status === 'late' ? `Late by ${done.offset} min` : done.status === 'early' ? `${Math.abs(done.offset)} min before the end` : tr('On time')}
              {done.site ? ` · ${done.site}` : ''}
            </AppText>
            <Button title={tr('Done')} onPress={() => goBack()} style={{ alignSelf: 'stretch', marginTop: 16 }} />
          </View>
        )}
      </Sheet>
      <LocationHelpSheet open={locationHelp} onClose={() => setLocationHelp(false)} onRetry={async () => (await loc.requestPermission()) === 'granted'} />
    </View>
  );
}

const styles = StyleSheet.create({
  missedLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, paddingVertical: 6 },
  topBar: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  round: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  pill: { height: 52, paddingHorizontal: 22, borderRadius: 26, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', flexShrink: 1, ...shadow.card },
  placeCard: { position: 'absolute', left: 16, right: 16, minHeight: 72, borderRadius: 24, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, ...shadow.raised },
  placeIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  zoneChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, ...shadow.raised },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong, marginTop: 10, marginBottom: 14 },
  bigClock: { fontSize: 46, lineHeight: 54, letterSpacing: -1 },
  notice: { marginTop: 12, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 },
  infoCard: { flex: 1, minHeight: 64, borderRadius: 18, backgroundColor: colors.canvas, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  extra: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mainButton: { marginTop: 16, height: 60, borderRadius: 30, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  lateBadge: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.redSoft },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reasonChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.canvas },
  reasonChipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  worked: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: colors.canvas },
  success: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
});
