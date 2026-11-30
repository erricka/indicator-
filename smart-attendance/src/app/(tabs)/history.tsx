import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActivityCard, EmptyState } from '@/components/attendance/cards';
import { AppText } from '@/components/ui/AppText';
import { Card, DatePill, HeaderButton, ProgressBar, type IconName } from '@/components/ui/primitives';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { useNow } from '@/hooks/useNow';
import { useAttendance } from '@/lib/attendance/AttendanceProvider';
import {
  breakMinutes,
  dayEvents,
  daySummaryStatus,
  scheduledMinutes,
  SUMMARY_LABEL,
  workedMinutes,
  type DaySummaryStatus,
} from '@/lib/attendance/rules';
import type { AttendanceDay, WorkShift } from '@/lib/api/types';
import { useSession } from '@/lib/auth/AuthProvider';
import {
  addDays,
  dayShortName,
  formatClock,
  formatDuration,
  formatHm,
  formatLongDate,
  fromDateKey,
  startOfWeek,
  toDateKey,
} from '@/lib/time';
import { colors, radius } from '@/theme';

const STATUS_COLOR: Record<DaySummaryStatus, string> = {
  present: colors.green,
  late: colors.orange,
  absent: colors.red,
  in_progress: colors.primary,
  day_off: colors.textSubtle,
  upcoming: colors.textSubtle,
};

export default function HistoryScreen() {
  const { user } = useSession();
  const { days, ensureRange, todayKey } = useAttendance();
  const now = useNow(60_000);
  const [selected, setSelected] = useState(todayKey);
  const [newestFirst, setNewestFirst] = useState(true);
  const shift = user.shift;

  const weekStartKey = toDateKey(startOfWeek(fromDateKey(selected)));
  const week = useMemo(
    () => Array.from({ length: 7 }, (_, i) => toDateKey(addDays(fromDateKey(weekStartKey), i))),
    [weekStartKey],
  );
  const isCurrentWeek = week.includes(todayKey);

  useEffect(() => {
    ensureRange(week[0], week[6] < todayKey ? week[6] : todayKey);
  }, [week, todayKey, ensureRange]);

  const day = days.get(selected);
  const status = daySummaryStatus(selected, day, shift, now);
  const events = useMemo(() => {
    const list = day ? dayEvents(day, shift) : [];
    return newestFirst ? [...list].reverse() : list;
  }, [day, shift, newestFirst]);

  const shiftWeek = (delta: number) => {
    const next = toDateKey(addDays(fromDateKey(selected), delta * 7));
    setSelected(next > todayKey ? todayKey : next);
  };

  return (
    <ScreenShell
      header={
        <ScreenTitle
          eyebrow="View your attendance details"
          title="Attendance History"
          right={
            <HeaderButton
              icon="today-outline"
              label="Jump to today"
              onPress={selected === todayKey ? undefined : () => setSelected(todayKey)}
            />
          }
        />
      }>
      <View style={styles.rowBetween}>
        <AppText variant="heading" style={{ fontSize: 22 }}>
          Select Date
        </AppText>
        <DatePill label={formatLongDate(fromDateKey(selected))} onPress={() => setSelected(todayKey)} />
      </View>

      <View style={styles.week}>
        <WeekArrow icon="chevron-back" label="Previous week" onPress={() => shiftWeek(-1)} />
        {week.map((key) => {
          const date = fromDateKey(key);
          const active = key === selected;
          const future = key > todayKey;
          const s = daySummaryStatus(key, days.get(key), shift, now);
          const dot = s === 'present' || s === 'late' || s === 'absent' || s === 'in_progress' ? STATUS_COLOR[s] : null;
          return (
            <Pressable
              key={key}
              disabled={future}
              onPress={() => setSelected(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled: future }}
              accessibilityLabel={`${formatLongDate(date)}, ${SUMMARY_LABEL[s]}`}
              style={[styles.weekDay, active && styles.weekDayActive, future && { opacity: 0.35 }]}>
              <AppText variant="caption" color={active ? '#fff' : colors.textOnDarkMuted}>
                {dayShortName(date)}
              </AppText>
              <AppText variant="heading" weight="semibold" color="#fff">
                {date.getDate()}
              </AppText>
              <View style={[styles.dot, { backgroundColor: dot ?? 'transparent' }, active && dot ? { backgroundColor: '#fff' } : null]} />
            </Pressable>
          );
        })}
        <WeekArrow
          icon="chevron-forward"
          label="Next week"
          onPress={isCurrentWeek ? undefined : () => shiftWeek(1)}
        />
      </View>

      <DaySummary day={day} status={status} shift={shift} now={now} />

      <View style={{ gap: 12 }}>
        <View style={styles.rowBetween}>
          <AppText variant="heading" style={{ fontSize: 22 }}>
            Result by Date
          </AppText>
          <Pressable
            onPress={() => setNewestFirst((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={newestFirst ? 'Sorted newest first' : 'Sorted oldest first'}
            style={({ pressed }) => [styles.sortPill, pressed && { opacity: 0.75 }]}>
            <Ionicons name="swap-vertical" size={16} color={colors.primary} />
            <AppText variant="label" weight="medium">
              {newestFirst ? 'Latest' : 'Earliest'}
            </AppText>
          </Pressable>
        </View>
        {events.length === 0 ? (
          <EmptyState
            icon={status === 'day_off' ? 'sunny-outline' : 'calendar-clear-outline'}
            title={status === 'day_off' ? 'Day off' : status === 'absent' ? 'No attendance recorded' : 'Nothing yet'}
            body={
              status === 'day_off'
                ? 'No shift was scheduled on this day.'
                : status === 'absent'
                  ? 'There is no check-in for this working day.'
                  : 'Check-ins for this day will show up here.'
            }
          />
        ) : (
          events.map((event) => <ActivityCard key={event.id} event={event} />)
        )}
      </View>
    </ScreenShell>
  );
}

function WeekArrow({ icon, label, onPress }: { icon: IconName; label: string; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress }}
      style={({ pressed }) => [styles.weekArrow, !onPress && { opacity: 0.25 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={18} color="#fff" />
    </Pressable>
  );
}

function DaySummary({
  day: d,
  status: s,
  shift,
  now,
}: {
  day: AttendanceDay | undefined;
  status: DaySummaryStatus;
  shift: WorkShift;
  now: Date;
}) {
  const worked = workedMinutes(d, now);
  const target = scheduledMinutes(shift);
  const pct = target > 0 ? worked / target : 0;
  const meta: [IconName, string][] = [
    ['log-in-outline', d?.checkIn ? formatClock(new Date(d.checkIn.at)) : '—'],
    ['log-out-outline', d?.checkOut ? formatClock(new Date(d.checkOut.at)) : '—'],
    ['cafe-outline', d ? formatDuration(breakMinutes(d, now)) : '—'],
  ];
  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <View style={styles.rowBetween}>
        <View style={styles.chip}>
          <View style={[styles.chipDot, { backgroundColor: STATUS_COLOR[s] }]} />
          <AppText variant="caption" weight="semibold">
            {SUMMARY_LABEL[s]}
          </AppText>
        </View>
        <AppText variant="caption" muted>
          {formatHm(shift.start)} – {formatHm(shift.end)}
        </AppText>
      </View>
      <View style={{ gap: 2 }}>
        <AppText variant="heading">{d?.checkIn ? `${formatDuration(worked)} worked` : 'No time recorded'}</AppText>
        <AppText variant="caption" muted numberOfLines={2}>
          {d?.checkIn?.areaName ?? 'Scheduled shift'} · target {formatDuration(target)}, {shift.breakMinutes} min break
        </AppText>
      </View>
      <View style={styles.metaRow}>
        {meta.map(([icon, text]) => (
          <View key={icon} style={styles.meta}>
            <Ionicons name={icon} size={15} color={colors.primary} />
            <AppText variant="caption" muted>
              {text}
            </AppText>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <ProgressBar value={pct} />
        <AppText variant="label" weight="bold">
          {Math.round(pct * 100)}
          <AppText variant="caption" muted>
            {' '}%
          </AppText>
        </AppText>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  week: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.ink,
    borderRadius: 24,
    padding: 6,
    gap: 2,
  },
  weekArrow: { width: 22, height: 44, alignItems: 'center', justifyContent: 'center' },
  weekDay: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.inner, gap: 2 },
  weekDayActive: { backgroundColor: colors.primary },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.field,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});
