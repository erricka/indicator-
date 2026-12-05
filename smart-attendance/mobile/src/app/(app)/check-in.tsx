import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttendanceMap } from '@/components/attendance/AttendanceMap';
import { appendPhotoFile, pickPhoto, type Photo } from '@/components/forms/pickers';
import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Input, Segmented, Sheet } from '@/components/ui/kit';
import { useNow } from '@/hooks/useNow';
import { api, ApiError } from '@/lib/api/client';
import { directUploads, uploadFile } from '@/lib/api/upload';
import { errorMessage, keys, useToday } from '@/lib/api/queries';
import type { AllowedArea, Today, WorkMode } from '@/lib/api/types';
import { checkinRule, minutesUntil, remainingMinutes } from '@/lib/attendance';
import { fmt } from '@/lib/format';
import { formatDistance, measureAll } from '@/lib/geo/geofence';
import { useLiveLocation } from '@/lib/location/useLiveLocation';
import { scanBus } from '@/lib/scan';
import { colors, radius, shadow } from '@/theme';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';

const WALK_M_PER_MIN = 80;

function toAreas(today: Today): AllowedArea[] {
  return today.locations.flatMap((l): AllowedArea[] => {
    if (l.kind === 'polygon' && l.polygon?.length) return [{ id: String(l.id), name: l.name, address: l.address ?? undefined, kind: 'polygon', points: l.polygon }];
    if (l.latitude == null || l.longitude == null) return [];
    return [{ id: String(l.id), name: l.name, address: l.address ?? undefined, kind: 'circle', center: { latitude: l.latitude, longitude: l.longitude }, radiusMeters: l.radius_meters }];
  });
}

export default function CheckInScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const today = useToday();
  const now = useNow(15_000);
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

  useEffect(() => scanBus.listen((v) => setQr(v)), []);

  const t = today.data;
  const next = t?.next ?? null;
  const target = t?.sessions.find((s) => s.timetable_id === next?.timetable_id) ?? null;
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
  const distance = nearest && !nearest.inside ? nearest.distanceToEdge : 0;
  // Without GPS, companies that accept the office network still let people check in.
  const locationOff = loc.permission === 'denied' || loc.permission === 'blocked' || (loc.fix === null && loc.error !== null);
  const networkCheckIn = onSiteRequired && locationOff && rule.networkAlone;

  const punch = async () => {
    if (!t || !next?.open || (reasonRequired && !reason.trim()) || punching.current) return;
    punching.current = true;
    setBusy(true);
    setError(null);
    try {
      const needsGps = !onSiteRequired || (rule.methods.includes('gps') && !(qr && rule.qrAlternative));
      const fix = needsGps ? await loc.getFreshFix(t.rules.max_gps_accuracy_meters).catch(() => null) : loc.fix;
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

  const headline = !t
    ? tr('Loading your shift…')
    : !next
      ? tr('You are done for today 🎉')
      : networkCheckIn
        ? tr(isOut ? 'Checking out on the office network' : 'Checking in on the office network')
        : loc.permission === 'denied' || loc.permission === 'blocked'
        ? tr('Location access is off')
        : !onSiteRequired
          ? tr(mode === 'remote' ? 'Remote check-in — your location is recorded' : 'Field check-in — your location is recorded')
          : inside
            ? next.open ? tr('You are in the clock-in area now') : tr('You are in the clock-in area now, clock-in available from {time}', { time: next.opens_at ? fmt.clock(next.opens_at) : '' })
            : inside === false
              ? tr('You are not in the clock-in area yet.')
              : tr('Finding your location…');
  const sub = !next
    ? tr('All sessions are complete. See you next shift!')
    : networkCheckIn
      ? tr("Location is off, so the office Wi-Fi confirms you're at work.")
    : !onSiteRequired
      ? tr('GPS must be genuine and accurate.')
      : inside === false
        ? rule.networkAlone && rule.qrAlternative ? tr('Move closer to the work area, connect to the office Wi-Fi, or scan the site QR.')
          : rule.networkAlone ? tr("Move closer to the work area, or connect to the office Wi-Fi.")
          : rule.qrAlternative ? tr('Move closer to the work area, or scan the site QR.')
          : tr('Move closer to the work area to clock in.')
        : next.open ? tr(isOut ? 'You can clock out now.' : 'You can clock in now.') : tr('Remaining time until you can clock in is {n} min.', { n: waitMin });

  return (
    <View style={{ flex: 1, backgroundColor: colors.mapLand }}>
      <AttendanceMap areas={areas} fix={loc.fix} inside={inside} focusAreaId={nearest?.area.id} recenterSignal={recenter} insetTop={insets.top + 60} insetBottom={380} style={StyleSheet.absoluteFill} />
      <View style={[styles.topBar, { top: insets.top + 10 }]}>
        <Pressable onPress={() => goBack()} style={styles.round} accessibilityLabel={tr('Back')}><Ionicons name="chevron-back" size={22} color={colors.text} /></Pressable>
        <View style={styles.pill}><AppText variant="label" weight="semibold" numberOfLines={2} style={{ textAlign: 'center' }}>{target ? `${tr(target.name)} · ${fmt.time12(target.start)}–${fmt.time12(target.end)}` : tr(isOut ? 'Clock Out' : 'Check in')}</AppText></View>
        <Pressable onPress={() => setRecenter((n) => n + 1)} style={styles.round} accessibilityLabel={tr('Re-centre map')}><Ionicons name="locate" size={20} color={colors.primary} /></Pressable>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" style={[styles.sheet, { maxHeight: height - insets.top - 86, bottom: insets.bottom + 12 }]} contentContainerStyle={styles.sheetBody}>
        <AppText weight="semibold" style={{ fontSize: 16, lineHeight: 23 }}>{headline}</AppText>
        <AppText variant="label" muted weight="regular" style={{ marginTop: 2 }}>{sub}</AppText>

        {(loc.permission === 'denied' || loc.permission === 'blocked' || loc.permission === 'undetermined') && (
          <Button title={tr(loc.permission === 'undetermined' ? 'Allow location' : 'Open location settings')} variant="secondary" icon="navigate-outline" onPress={loc.permission === 'undetermined' ? loc.requestPermission : loc.openSettings} style={{ marginTop: 12 }} />
        )}

        <AppText variant="label" weight="medium" style={{ marginTop: 14, marginBottom: 8 }}>{tr('Estimated')}</AppText>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={styles.tile}>
            <Ionicons name="time-outline" size={20} color={colors.orange} />
            <AppText variant="caption" muted style={{ marginTop: 8 }}>{tr('Estimated Time')}</AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="walk-outline" size={14} color={colors.text} />
              <AppText weight="semibold">{Math.ceil(distance / WALK_M_PER_MIN)} Min</AppText>
            </View>
          </View>
          <View style={styles.tile}>
            <Ionicons name="location-outline" size={20} color={colors.primary} />
            <AppText variant="caption" muted style={{ marginTop: 8 }}>{tr('Distance to Work')}</AppText>
            <AppText weight="semibold">{nearest ? (distance ? formatDistance(distance) : tr('Inside')) : '—'}</AppText>
          </View>
        </View>
        <View style={styles.until}>
          <AppText variant="caption" muted>
            {next && !next.open ? tr('Time Until Clock-in ') : target ? tr('Remaining time of recent shift ') : ''}
            <AppText variant="caption" weight="semibold">{next && !next.open ? tr('{n} minutes', { n: waitMin }) : t && target ? fmt.long(remainingMinutes(t, target, now)) : ''}</AppText>
            {nearest && <AppText variant="caption" muted>{`  ·  ${nearest.area.name}${loc.fix?.accuracy ? ` · ±${Math.round(loc.fix.accuracy)} m` : ''}`}</AppText>}
          </AppText>
        </View>

        {next && (assignedMode || allowedModes.length <= 1) && (
          <AppText style={{ marginTop: 12 }} weight="semibold">
            {tr('Attendance mode')}: {tr(mode === 'office' ? 'Office' : mode === 'remote' ? 'Remote' : 'Field')}
          </AppText>
        )}
        {next && !assignedMode && allowedModes.length > 1 && (
          <View style={{ marginTop: 12 }}>
            <Segmented value={mode} onChange={setMode} items={allowedModes.map((m) => ({ value: m, label: m === 'office' ? tr('Office') : m === 'remote' ? tr('Remote') : tr('Field') }))} />
          </View>
        )}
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
        {reasonRequired && (
          <View style={{ marginTop: 12, gap: 6 }}>
            <AppText variant="label">{tr('Late reason (required)')}</AppText>
            <Input value={reason} onChangeText={(value) => setLateNote({ key: actionKey ?? '', text: value })} placeholder={tr('Enter your reason')} maxLength={250} multiline />
          </View>
        )}
        {error && <View style={{ marginTop: 12 }}><Banner text={error} /></View>}
        {next ? (
          <Button
            title={isOut ? tr('Clock Out') : next.open ? tr('Clock In Now') : `Clock In from ${next.opens_at ? fmt.clock(next.opens_at) : ''}`}
            icon={isOut ? 'exit-outline' : 'enter-outline'}
            disabled={!next.open || (reasonRequired && !reason.trim()) || (t?.rules.require_selfie && !selfie) || (onSiteRequired && rule.qrRequired && !qr)}
            loading={busy && !confirmOut}
            onPress={() => (isOut ? setCheckoutToConfirm(actionKey) : punch())}
            style={{ marginTop: 14 }}
          />
        ) : (
          <Button title={tr('Back to home')} variant="secondary" onPress={() => goBack()} style={{ marginTop: 14 }} />
        )}
      </ScrollView>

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
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  pill: { flexShrink: 1, paddingHorizontal: 12, paddingVertical: 7, minHeight: 36, borderRadius: 18, backgroundColor: colors.card, justifyContent: 'center', ...shadow.card },
  sheet: { position: 'absolute', left: 12, right: 12, backgroundColor: colors.card, borderRadius: 24, ...shadow.raised },
  sheetBody: { padding: 16 },
  tile: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.inner, padding: 12 },
  until: { marginTop: 10, borderRadius: 10, backgroundColor: colors.primarySoft, paddingVertical: 9, paddingHorizontal: 10, alignItems: 'center' },
  extra: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  worked: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: colors.canvas },
  success: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
});
