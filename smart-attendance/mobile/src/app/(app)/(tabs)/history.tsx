import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActivityCard, CheckOutCard, CompactCard, EmptyState, hhmm, statusTone } from '@/components/attendance/cards';
import { AppText } from '@/components/ui/AppText';
import { Card, DatePill, HeaderButton, ProgressBar } from '@/components/ui/primitives';
import { OptionsSheet, type SheetOption } from '@/components/ui/OptionsSheet';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { useNow } from '@/hooks/useNow';
import { useAttendance } from '@/lib/attendance/AttendanceProvider';
import { dayEvents, daySummaryStatus, periodStats, SUMMARY_LABEL, type TimelineEvent } from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import {
  addDays,
  dayShortName,
  formatDuration,
  formatLongDate,
  formatMonthYear,
  fromDateKey,
  minutesBetween,
  startOfWeek,
  toDateKey,
} from '@/lib/time';
import { colors, radius } from '@/theme';

type Filter = 'all' | 'check_in' | 'check_out' | 'breaks';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All activity' },
  { value: 'check_in', label: 'Check-ins' },
  { value: 'check_out', label: 'Check-outs' },
  { value: 'breaks', label: 'Breaks' },
];
// A break is shown as one card (its start event); the separate end event is hidden.
const matches = (f: Filter, e: TimelineEvent) =>
  e.type !== 'break_end' && (f === 'all' || (f === 'breaks' ? e.type === 'break_start' : e.type === f));

export default function HistoryScreen() {
  const { user } = useSession();
  const { days, ensureRange, todayKey } = useAttendance();
  const now = useNow(60_000);
  const [selected, setSelected] = useState(todayKey);
  const [newestFirst, setNewestFirst] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [sheet, setSheet] = useState<'filter' | 'more' | 'sort' | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const shift = user.shift;

  const weekStartKey = toDateKey(startOfWeek(fromDateKey(selected)));
  const week = useMemo(
    () => Array.from({ length: 7 }, (_, i) => toDateKey(addDays(fromDateKey(weekStartKey), i))),
    [weekStartKey],
  );
  const isCurrentWeek = week.includes(todayKey);

  // The selected month, up to today, for the Present / Late / Absent tiles.
  const month = useMemo(() => {
    const d = fromDateKey(selected);
    const start = new Date(d.getFullYear(), d.getMonth(), 1);
    const keys: string[] = [];
    for (let k = start; k.getMonth() === d.getMonth() && toDateKey(k) <= todayKey; k = addDays(k, 1)) keys.push(toDateKey(k));
    return { label: formatMonthYear(d), keys };
  }, [selected, todayKey]);

  useEffect(() => {
    const from = [week[0], month.keys[0] ?? week[0]].sort()[0];
    const to = week[6] < todayKey ? week[6] : todayKey;
    ensureRange(from, to);
  }, [week, month, todayKey, ensureRange]);

  const stats = periodStats(month.keys, days, shift, now);
  const day = days.get(selected);
  const status = daySummaryStatus(selected, day, shift, now);
  const events = useMemo(() => {
    const list = (day ? dayEvents(day, shift) : []).filter((e) => matches(filter, e));
    return newestFirst ? [...list].reverse() : list;
  }, [day, shift, newestFirst, filter]);

  const shiftWeek = (delta: number) => {
    if (delta > 0 && isCurrentWeek) return;
    const next = toDateKey(addDays(fromDateKey(selected), delta * 7));
    setSelected(next > todayKey ? todayKey : next);
  };

  const sheets: Record<'filter' | 'more' | 'sort', { title: string; options: SheetOption[] }> = {
    filter: {
      title: 'Show',
      options: FILTERS.map((f) => ({ label: f.label, selected: filter === f.value, onPress: () => setFilter(f.value) })),
    },
    sort: {
      title: 'Sort by',
      options: [
        { label: 'Earliest first', icon: 'arrow-down', selected: !newestFirst, onPress: () => setNewestFirst(false) },
        { label: 'Latest first', icon: 'arrow-up', selected: newestFirst, onPress: () => setNewestFirst(true) },
      ],
    },
    more: {
      title: 'Go to',
      options: [
        { label: 'Today', icon: 'today-outline', onPress: () => setSelected(todayKey) },
        { label: 'Previous week', icon: 'chevron-back', onPress: () => shiftWeek(-1) },
        { label: 'Next week', icon: 'chevron-forward', disabled: isCurrentWeek, onPress: () => shiftWeek(1) },
      ],
    },
  };

  const breakCard = (e: TimelineEvent) => {
    const b = day?.breaks.find((x) => new Date(x.start).getTime() === e.at.getTime());
    const end = b?.end ? new Date(b.end) : day?.checkOut ? new Date(day.checkOut.at) : null;
    const mins = minutesBetween(e.at, end ?? now);
    return (
      <CompactCard
        key={e.id}
        icon="cafe-outline"
        title="Break"
        subtitle={`${hhmm(e.at)} – ${end ? hhmm(end) : 'ongoing'}`}
        time={formatDuration(mins)}
        note={e.status?.label}
        noteTone={statusTone(e.status)}
      />
    );
  };

  return (
    <ScreenShell
      header={
        <ScreenTitle
          eyebrow="View your attendance details"
          title="Attendance History"
          right={
            <>
              <HeaderButton
                icon="filter"
                label={`Filter: ${FILTERS.find((f) => f.value === filter)?.label}`}
                badge={filter !== 'all'}
                onPress={() => setSheet('filter')}
              />
              <HeaderButton icon="ellipsis-vertical" label="More" onPress={() => setSheet('more')} />
            </>
          }
        />
      }>
      <View style={styles.rowBetween}>
        <AppText variant="heading">
          Select Date
        </AppText>
        <DatePill label={formatLongDate(fromDateKey(selected))} onPress={() => setSelected(todayKey)} />
      </View>

      <View
        style={styles.week}
        accessibilityHint="Swipe left or right to change week"
        onTouchStart={(e) => {
          touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onTouchEnd={(e) => {
          const s = touchStart.current;
          touchStart.current = null;
          if (!s) return;
          const dx = e.nativeEvent.pageX - s.x;
          const dy = e.nativeEvent.pageY - s.y;
          if (Math.abs(dx) > 50 && Math.abs(dy) < 40) shiftWeek(dx < 0 ? 1 : -1);
        }}>
        {week.map((key) => {
          const date = fromDateKey(key);
          const active = key === selected;
          const future = key > todayKey;
          return (
            <Pressable
              key={key}
              disabled={future}
              onPress={() => setSelected(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled: future }}
              accessibilityLabel={`${formatLongDate(date)}, ${SUMMARY_LABEL[daySummaryStatus(key, days.get(key), shift, now)]}`}
              style={[styles.weekDay, active && styles.weekDayActive, future && { opacity: 0.4 }]}>
              <AppText variant="body" weight="medium" color={active ? '#fff' : colors.textOnDarkMuted} style={{ fontSize: 13.5 }}>
                {dayShortName(date)}
              </AppText>
              <AppText variant="heading" weight="bold" color="#fff" style={{ fontSize: 18, lineHeight: 23 }}>
                {date.getDate()}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.stats} accessibilityLabel={`${month.label}`}>
        <StatTile label="Present" count={stats.presentDays} of={stats.workingDays} color={colors.primary} />
        <StatTile label="Late" count={stats.lateDays} of={stats.workingDays} color={colors.accent} />
        <StatTile label="Absent" count={stats.absentDays} of={stats.workingDays} color={colors.red} />
      </View>

      <View style={{ gap: 14 }}>
        <View style={styles.rowBetween}>
          <AppText variant="heading">
            Result by Date
          </AppText>
          <Pressable
            onPress={() => setSheet('sort')}
            accessibilityRole="button"
            accessibilityLabel={`Sort by, ${newestFirst ? 'latest first' : 'earliest first'}`}
            style={({ pressed }) => [styles.sortPill, pressed && { opacity: 0.75 }]}>
            <Ionicons name="swap-vertical" size={17} color={colors.primary} />
            <AppText variant="body" weight="bold" style={{ fontSize: 15 }}>
              Sort By
            </AppText>
          </Pressable>
        </View>
        {events.length === 0 ? (
          <EmptyState
            icon={status === 'leave' ? 'airplane-outline' : status === 'day_off' ? 'sunny-outline' : 'calendar-clear-outline'}
            title={
              status === 'leave'
                ? 'On leave'
                : status === 'day_off'
                  ? 'Day off'
                  : status === 'absent'
                    ? 'No attendance recorded'
                    : filter !== 'all'
                      ? 'Nothing matches the filter'
                      : 'Nothing yet'
            }
            body={
              status === 'leave'
                ? 'This day is covered by approved leave.'
                : status === 'day_off'
                  ? 'No shift was scheduled on this day.'
                  : status === 'absent'
                    ? 'There is no check-in for this working day.'
                    : 'Check-ins for this day will show up here.'
            }
          />
        ) : (
          events.map((event) =>
            event.type === 'check_in' ? (
              <ActivityCard key={event.id} event={event} showPlace />
            ) : event.type === 'check_out' ? (
              <CheckOutCard key={event.id} event={event} />
            ) : (
              breakCard(event)
            ),
          )
        )}
      </View>

      {sheet ? (
        <OptionsSheet visible title={sheets[sheet].title} options={sheets[sheet].options} onClose={() => setSheet(null)} />
      ) : null}
    </ScreenShell>
  );
}

function StatTile({ label, count, of, color }: { label: string; count: number; of: number; color: string }) {
  return (
    <Card style={styles.stat}>
      <AppText variant="body" weight="regular" color="#3F4048" style={{ fontSize: 14 }}>
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
        <AppText variant="title" weight="extrabold" style={{ fontSize: 22, lineHeight: 27 }}>
          {count}
        </AppText>
        <AppText variant="body" weight="regular" muted style={{ marginBottom: 2, fontSize: 14 }}>
          {count === 1 ? 'day' : 'days'}
        </AppText>
      </View>
      <ProgressBar value={of > 0 ? count / of : 0} tone={color} height={6} />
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
  weekDay: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: radius.inner, gap: 1 },
  weekDayActive: { backgroundColor: colors.primary },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, gap: 5, padding: 12, paddingBottom: 14, borderRadius: 22 },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
});
