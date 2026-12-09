import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ClockButton } from '@/components/attendance/ClockButton';
import { AllowAlertsCard } from '@/components/AllowAlertsCard';
import { NewVersionBanner } from '@/components/NewVersionBanner';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Card, Chip, Empty, IconTile, Screen, SectionTitle, type IconName, type Tone } from '@/components/ui/kit';
import { useNow } from '@/hooks/useNow';
import type { PunchSummary } from '@/lib/api/types';
import { errorMessage, useToday } from '@/lib/api/queries';
import { currentSessionView, remainingMinutes } from '@/lib/attendance';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { fmt, greeting } from '@/lib/format';
import { colors } from '@/theme';
import { getLang, tr } from '@/lib/i18n';

const PUNCH_STATUS: Record<string, { label: string; tone: Tone }> = {
  normal: { label: 'On time', tone: 'green' },
  late: { label: 'Late', tone: 'amber' },
  early: { label: 'Early', tone: 'amber' },
  rest_day: { label: 'Rest day', tone: 'blue' },
};

export default function HomeScreen() {
  const { user } = useMe();
  const { can } = useAuth();
  const today = useToday();
  const now = useNow(30_000);
  const { width } = useWindowDimensions();
  const current = today.data ? currentSessionView(today.data, now) : null;
  const next = today.data?.next;
  const punches = useMemo(() => {
    const t = today.data;
    if (!t) return [];
    const list: (PunchSummary & { session: string })[] = [];
    t.sessions.forEach((s) => {
      if (s.in) list.push({ ...s.in, session: s.name });
      if (s.out) list.push({ ...s.out, session: s.name });
    });
    t.extra_punches.forEach((p) => list.push({ ...p, session: tr('Extra') }));
    return list.sort((a, b) => b.at.localeCompare(a.at));
  }, [today.data]);

  const actions: { icon: IconName; label: string; tone: Tone; to: string }[] = [
    { icon: 'airplane-outline', label: tr('Leave'), tone: 'purple', to: '/leave' },
    { icon: 'finger-print-outline', label: tr('Missed punch'), tone: 'red', to: '/missed' },
    { icon: 'timer-outline', label: tr('Overtime'), tone: 'orange', to: '/overtime' },
    can('requests.approve') ? { icon: 'people-outline', label: tr('My team'), tone: 'green', to: '/team' } : { icon: 'calendar-outline', label: tr('Public Holidays'), tone: 'amber', to: '/holidays' },
  ];

  return (
    <Screen tabBar refreshControl={<RefreshControl refreshing={today.isRefetching} onRefresh={() => void today.refetch()} tintColor={colors.primary} />}>
      <NewVersionBanner />
      <AllowAlertsCard />
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <AppText variant="label" muted weight="regular">{greeting(now)}</AppText>
          <AppText variant="heading">{user.name}</AppText>
        </View>
        <Pressable onPress={() => router.push('/profile')} accessibilityLabel={tr('Profile')}><Avatar name={user.name} size={46} src={user.avatar_url} /></Pressable>
      </View>

      {today.error && <View style={{ marginTop: 16 }}><Banner text={errorMessage(today.error) ?? ''} /></View>}
      {today.data && !today.data.working && (
        <View style={{ marginTop: 16 }}>
          <Banner tone="blue" icon="sunny-outline" text={today.data.holiday ? tr('Public holiday: {name}. Enjoy your day off!', { name: today.data.holiday }) : today.data.reason === 'day_off' ? tr('You are rostered off today.') : today.data.reason === 'not_started' ? tr('Your work here has not started yet. Nothing to clock today.') : tr("It's the weekend — no shift today.")} />
        </View>
      )}

      <View style={{ alignItems: 'center', marginTop: 12 }}>
        <ClockButton
          size={Math.min(172, (width - 40) / 1.42)}
          state={current?.state ?? (next?.type ?? (today.data?.working === false ? 'off' : 'waiting'))}
          subtitle={current?.subtitle ?? (next ? tr(next.label) : today.data?.holiday ?? (today.isLoading ? tr('Loading…') : tr('No shift today')))}
          progress={current?.progress}
          onPress={next ? () => router.push('/check-in') : undefined}
        />
      </View>

      {current && today.data && (
        <Card style={{ marginTop: 16, padding: 0 }}>
          <View style={{ flexDirection: 'row' }}>
            <View style={styles.timeCell}>
              <Ionicons name="play-outline" size={20} color={colors.textMuted} />
              <View style={{ flex: 1 }}><AppText variant="caption" muted>{tr('Shift Start Time')}</AppText><AppText weight="semibold">{fmt.time12(current.session.start)}</AppText></View>
            </View>
            <View style={styles.divider} />
            <View style={styles.timeCell}>
              <Ionicons name="flag-outline" size={20} color={colors.green} />
              <View style={{ flex: 1 }}><AppText variant="caption" muted>{tr('Shift End Time')}</AppText><AppText weight="semibold">{fmt.time12(current.session.end)}</AppText></View>
            </View>
          </View>
          <View style={styles.remaining}>
            <AppText variant="caption" muted style={{ textAlign: 'center' }}>
              {current.state === 'done' ? tr('Worked today ') : tr('Remaining time of recent shift ')}
              <AppText variant="caption" weight="semibold">{current.state === 'done' ? fmt.long(today.data.worked_minutes) : fmt.long(remainingMinutes(today.data, current.session, now))}</AppText>
            </AppText>
          </View>
        </Card>
      )}

      <View style={styles.actions}>
        {actions.map((a) => (
          <Pressable key={a.label} onPress={() => router.push(a.to as never)} style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}>
            <IconTile icon={a.icon} tone={a.tone} size={44} />
            <AppText variant="caption" weight="medium" style={[{ textAlign: 'center' }, getLang() === 'km' && { fontSize: 10, lineHeight: 15 }]} numberOfLines={2}>{a.label}</AppText>
          </Pressable>
        ))}
      </View>

      <SectionTitle title={tr('Last activities')} action={tr("See all")} onAction={() => router.push('/history')} />
      {punches.length === 0 ? (
        <Card><Empty icon="finger-print-outline" title={tr('No activity yet today')} body={tr('Your check-ins and check-outs will show up here.')} /></Card>
      ) : (
        <View style={{ gap: 10 }}>
          {punches.map((p) => {
            const s = PUNCH_STATUS[p.status] ?? { label: p.status, tone: 'gray' as Tone };
            return (
              <Card key={p.id} style={styles.activity}>
                <View style={styles.activityIcon}><Ionicons name={p.type === 'in' ? 'enter-outline' : 'exit-outline'} size={20} color={colors.text} /></View>
                <View style={{ flex: 1 }}>
                  <AppText weight="medium">{p.type === 'in' ? tr('Clock in') : tr('Clock out')}</AppText>
                  <AppText variant="caption" muted>{tr(p.session)} · {fmt.dayLabel(today.data!.date)}</AppText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AppText weight="medium">{fmt.clock(p.at)}</AppText>
                  <AppText variant="caption" color={s.tone === 'green' ? colors.green : s.tone === 'amber' ? colors.amber : colors.primary}>
                    {tr(s.label)}{p.status === 'late' && p.offset_minutes ? ` ${tr('{n}m', { n: p.offset_minutes })}` : ''}
                  </AppText>
                </View>
              </Card>
            );
          })}
        </View>
      )}
      {today.data?.shift && <View style={{ marginTop: 16, alignItems: 'center' }}><Chip icon="briefcase-outline" label={tr(today.data.shift.name)} /></View>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  timeCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  divider: { width: 1, backgroundColor: colors.border, marginVertical: 12 },
  remaining: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.canvas, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  action: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  activityIcon: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
});
