import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { ActivityCard, ClockText, EmptyState, OverviewCard, statusTone } from '@/components/attendance/cards';
import { AppText } from '@/components/ui/AppText';
import { Avatar, Badge, DatePill, HeaderButton, SectionHeader } from '@/components/ui/primitives';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { useNow } from '@/hooks/useNow';
import { useAttendance } from '@/lib/attendance/AttendanceProvider';
import {
  breakStatus,
  checkInStatus,
  checkOutStatus,
  dayEvents,
  dayPhase,
  isWorkDay,
  workedMinutes,
  type PunchStatus,
} from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { formatClock, formatHm, formatLongDate, formatShortDate, fromDateKey, minutesOfDay, parseHm } from '@/lib/time';
import { colors } from '@/theme';

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useSession();
  const { today, days, todayKey, refresh, leaveRequests } = useAttendance();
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
  const worked = workedMinutes(today, now);

  const recent = useMemo(
    () =>
      [...days.values()]
        .filter((d) => d.date <= todayKey)
        .flatMap((d) => dayEvents(d, shift).filter((e) => e.type === 'check_in' || e.type === 'check_out'))
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, 3),
    [days, shift, todayKey],
  );

  const notifications = useMemo(() => {
    const list: string[] = [];
    if (phase === 'not_started' && isWorkDay(now, shift) && nowMins >= parseHm(shift.start) && !today?.leave) {
      list.push(`You haven't checked in yet. Your shift started at ${formatHm(shift.start)}.`);
    }
    for (const r of leaveRequests.filter((x) => x.status === 'pending')) {
      list.push(
        `Leave request ${formatShortDate(fromDateKey(r.from))}${r.to !== r.from ? ` – ${formatShortDate(fromDateKey(r.to))}` : ''} is waiting for approval.`,
      );
    }
    return list;
  }, [phase, now, nowMins, shift, today, leaveRequests]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const goCheckIn = () => router.push('/check-in');

  return (
    <ScreenShell
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      header={
        <View style={{ gap: 26 }}>
          <View style={styles.topRow}>
            <HeaderButton icon="grid" label="Monthly report" onPress={() => router.navigate('/report')} />
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <HeaderButton
                icon="notifications-outline"
                label={notifications.length ? `${notifications.length} notifications` : 'Notifications'}
                badge={notifications.length > 0}
                onPress={() =>
                  Alert.alert('Notifications', notifications.length ? notifications.join('\n\n') : "You're all caught up.")
                }
              />
              <Pressable onPress={() => router.navigate('/profile')} accessibilityRole="button" accessibilityLabel="Your profile">
                <Avatar name={user.name} size={52} ring />
              </Pressable>
            </View>
          </View>
          <ScreenTitle eyebrow="Time to do what you do best" title={`What's up, ${firstName}!`} />
        </View>
      }>
      <View style={styles.rowBetween}>
        <AppText variant="heading">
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
            value={<ClockText date={inAt} fontSize={21} />}
            badge={inAt ? <TileBadge status={checkInStatus(inAt, shift)} /> : undefined}
            showPlaceholderBadge
            caption={
              inAt
                ? 'Checked in success'
                : today?.leave
                  ? 'On leave today'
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
            value={<ClockText date={outAt} fontSize={21} />}
            badge={outAt ? <TileBadge status={checkOutStatus(outAt, shift)} /> : undefined}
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
            icon="cafe-outline"
            title="Break"
            value={<ClockText date={breakAt} fontSize={21} />}
            badge={breakAt ? <TileBadge status={breakStatus(breakAt, shift)} /> : undefined}
            showPlaceholderBadge
            caption={
              phase === 'on_break'
                ? 'Break ongoing'
                : lastBreak
                  ? 'Break finished'
                  : `Break from ${formatHm(shift.breakStart)}`
            }
            onPress={goCheckIn}
          />
          <OverviewCard
            icon="stopwatch-outline"
            title="Work hours"
            value={
              <View style={styles.hoursRow}>
                <AppText variant="body" weight="bold" style={{ fontSize: 16, marginRight: 9, marginBottom: 3 }}>
                  Total
                </AppText>
                <AppText variant="clock" style={{ fontSize: 22 }}>
                  {Math.floor(worked / 60)}
                </AppText>
                <AppText variant="caption" weight="semibold" muted style={styles.unit}>
                  h
                </AppText>
                <AppText variant="clock" style={{ fontSize: 22 }}>
                  {Math.floor(worked % 60)}
                </AppText>
                <AppText variant="caption" weight="semibold" muted style={styles.unit}>
                  m
                </AppText>
              </View>
            }
            caption={`Updated ${formatClock(now)}`}
            onPress={() => router.navigate('/report')}
          />
        </View>
      </View>

      <View style={{ gap: 14 }}>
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

function TileBadge({ status }: { status: PunchStatus }) {
  return <Badge label={status.label} tone={statusTone(status)} variant="tile" />;
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  grid: { flexDirection: 'row', gap: 10 },
  hoursRow: { flexDirection: 'row', alignItems: 'flex-end' },
  unit: { marginBottom: 4, marginLeft: 2, marginRight: 5 },
});
