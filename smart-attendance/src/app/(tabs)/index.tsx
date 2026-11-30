import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { ActivityCard, ClockText, EmptyState, OverviewCard, statusTone } from '@/components/attendance/cards';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Badge, Button, Card, DatePill, HeaderButton, ProgressBar, SectionHeader } from '@/components/ui/primitives';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { useNow } from '@/hooks/useNow';
import { useAttendance } from '@/lib/attendance/AttendanceProvider';
import {
  breakMinutes,
  breakStatus,
  checkInStatus,
  checkOutStatus,
  dayEvents,
  dayPhase,
  periodStats,
  scheduledMinutes,
  workedMinutes,
} from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { addDays, formatDuration, formatHm, formatHours, formatLongDate, formatShortDate, minutesOfDay, parseHm, toDateKey } from '@/lib/time';
import { colors } from '@/theme';

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useSession();
  const { today, days, todayKey, refresh, loading } = useAttendance();
  const now = useNow(30_000);
  const [refreshing, setRefreshing] = useState(false);
  const shift = user.shift;
  const phase = dayPhase(today);
  const firstName = user.name.split(' ')[0];

  const inAt = today?.checkIn ? new Date(today.checkIn.at) : null;
  const outAt = today?.checkOut ? new Date(today.checkOut.at) : null;
  const lastBreak = today?.breaks[today.breaks.length - 1] ?? null;
  const breakAt = lastBreak ? new Date(lastBreak.start) : null;
  const nowMins = minutesOfDay(now);

  const month = useMemo(() => {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const keys: string[] = [];
    for (let d = start; toDateKey(d) <= todayKey; d = addDays(d, 1)) keys.push(toDateKey(d));
    return { start, stats: periodStats(keys, days, shift, now) };
  }, [days, shift, now, todayKey]);

  const recent = useMemo(() => {
    const all = [...days.values()]
      .filter((d) => d.date <= todayKey)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3)
      .flatMap((d) => dayEvents(d, shift).filter((e) => e.type === 'check_in' || e.type === 'check_out'));
    return all.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 3);
  }, [days, shift, todayKey]);

  const worked = workedMinutes(today, now);
  const target = scheduledMinutes(shift);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const goCheckIn = () => router.navigate('/check-in');

  return (
    <ScreenShell
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      header={
        <View style={{ gap: 26 }}>
          <View style={styles.topRow}>
            <HeaderButton icon="grid" label="Attendance history" onPress={() => router.navigate('/history')} />
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <HeaderButton
                icon="notifications"
                label="Notifications"
                onPress={() => Alert.alert('Notifications', "You're all caught up.")}
              />
              <Pressable onPress={() => router.navigate('/profile')} accessibilityRole="button" accessibilityLabel="Your profile">
                <Avatar name={user.name} size={56} ring />
              </Pressable>
            </View>
          </View>
          <ScreenTitle eyebrow="Time to do what you do best" title={`What's up, ${firstName}!`} />
        </View>
      }>
      <View style={styles.rowBetween}>
        <AppText variant="heading" style={{ fontSize: 22 }}>
          Overview
        </AppText>
        <DatePill label={formatLongDate(now)} />
      </View>

      <View style={{ gap: 10 }}>
        <View style={styles.grid}>
          <OverviewCard
            icon="arrow-down"
            iconRotate="45deg"
            title="Check in"
            value={<ClockText date={inAt} />}
            badge={inAt ? <BadgeFor status={checkInStatus(inAt, shift)} /> : undefined}
            showPlaceholderBadge
            caption={
              inAt
                ? 'Checked in success'
                : nowMins >= parseHm(shift.start)
                  ? 'Not checked in yet'
                  : `Shift starts ${formatHm(shift.start)}`
            }
            onPress={goCheckIn}
          />
          <OverviewCard
            icon="arrow-up"
            iconRotate="45deg"
            title="Check out"
            value={<ClockText date={outAt} />}
            badge={outAt ? <BadgeFor status={checkOutStatus(outAt, shift)} /> : undefined}
            showPlaceholderBadge
            caption={
              outAt
                ? 'Checked out success'
                : !inAt || nowMins < parseHm(shift.end)
                  ? "It's not time yet"
                  : 'Ready to check out'
            }
            onPress={goCheckIn}
          />
        </View>
        <View style={styles.grid}>
          <OverviewCard
            icon="timer-outline"
            title="Break"
            value={<ClockText date={breakAt} />}
            badge={breakAt ? <BadgeFor status={breakStatus(breakAt, shift)} /> : undefined}
            showPlaceholderBadge
            caption={
              phase === 'on_break'
                ? 'Break ongoing'
                : lastBreak && today
                  ? `Break total ${formatDuration(breakMinutes(today, now))}`
                  : `Break from ${formatHm(shift.breakStart)}`
            }
            onPress={goCheckIn}
          />
          <OverviewCard
            icon="hourglass-outline"
            title="Overtime"
            value={
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                <AppText variant="label" weight="medium" muted style={{ marginRight: 6, marginBottom: 4 }}>
                  Total
                </AppText>
                <AppText variant="clock" weight="semibold">
                  {formatHours(month.stats.overtimeMinutes)}
                </AppText>
                <AppText variant="caption" muted style={{ marginBottom: 3 }}>
                  Hour
                </AppText>
              </View>
            }
            caption={`Since ${formatShortDate(month.start)}`}
            onPress={() => router.navigate('/history')}
          />
        </View>
      </View>

      <TodayCard
        phase={phase}
        worked={worked}
        target={target}
        loading={loading}
        onCheckIn={goCheckIn}
      />

      <View style={{ gap: 12 }}>
        <SectionHeader title="Recent Activity" action="See All" onAction={() => router.navigate('/history')} />
        {recent.length === 0 ? (
          <EmptyState icon="time-outline" title="No activity yet" body="Your check-ins and check-outs will appear here." />
        ) : (
          recent.map((event) => <ActivityCard key={event.id} event={event} />)
        )}
      </View>
    </ScreenShell>
  );
}

function BadgeFor({ status }: { status: ReturnType<typeof checkInStatus> }) {
  return <Badge label={status.label} tone={statusTone(status)} />;
}

function TodayCard({
  phase,
  worked,
  target,
  loading,
  onCheckIn,
}: {
  phase: ReturnType<typeof dayPhase>;
  worked: number;
  target: number;
  loading: boolean;
  onCheckIn: () => void;
}) {
  const label = {
    not_started: "You haven't checked in today",
    working: 'Working now',
    on_break: 'On a break',
    finished: 'Done for today',
  }[phase];
  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <AppText variant="caption" muted>
            Today
          </AppText>
          <AppText variant="body" weight="bold">
            {loading ? 'Loading…' : label}
          </AppText>
        </View>
        <AppText variant="heading" weight="bold">
          {formatDuration(worked)}
          <AppText variant="caption" muted>{`  / ${formatDuration(target)}`}</AppText>
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ProgressBar value={target > 0 ? worked / target : 0} />
        <AppText variant="caption" weight="semibold">
          {target > 0 ? Math.min(999, Math.round((worked / target) * 100)) : 0}%
        </AppText>
      </View>
      {phase === 'not_started' ? <Button title="Check in now" icon="location" onPress={onCheckIn} /> : null}
      {phase === 'working' || phase === 'on_break' ? (
        <Button title={phase === 'on_break' ? 'End break' : 'Check out'} variant="light" onPress={onCheckIn} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  grid: { flexDirection: 'row', gap: 10 },
});
