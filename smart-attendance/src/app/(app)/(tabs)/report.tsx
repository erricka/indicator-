import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Donut, WeekChart } from '@/components/report/charts';
import { LEAVE_LABEL, RequestLeaveSheet } from '@/components/report/RequestLeaveSheet';
import { AppText } from '@/components/ui/AppText';
import { Badge, Card, HeaderButton, ProgressBar } from '@/components/ui/primitives';
import { ScreenShell, ScreenTitle } from '@/components/ui/ScreenShell';
import { useNow } from '@/hooks/useNow';
import type { LeaveRequest, LeaveType } from '@/lib/api/types';
import { describeError, useAttendance } from '@/lib/attendance/AttendanceProvider';
import { monthCsv, monthKeys, weekHours } from '@/lib/attendance/report';
import { periodStats, scheduledMinutes } from '@/lib/attendance/rules';
import { useSession } from '@/lib/auth/AuthProvider';
import { shareCsv } from '@/lib/export/shareCsv';
import { addDays, formatDuration, formatMonthLong, formatShortDate, fromDateKey, toDateKey } from '@/lib/time';
import { colors } from '@/theme';

const STATUS_TONE = { pending: 'amber', approved: 'green', rejected: 'red' } as const;

export default function ReportScreen() {
  const { user } = useSession();
  const { days, ensureRange, todayKey, leaveRequests, requestLeave } = useAttendance();
  const now = useNow(60_000);
  const today = fromDateKey(todayKey);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const shift = user.shift;

  const isCurrentMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const keys = useMemo(() => monthKeys(month, todayKey), [month, todayKey]);
  // "This week" for the current month; the month's last week when looking back.
  const weekAnchor = isCurrentMonth ? today : new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weekStartKey = toDateKey(addDays(weekAnchor, -((weekAnchor.getDay() + 6) % 7)));

  useEffect(() => {
    const from = keys[0] < weekStartKey ? keys[0] : weekStartKey;
    if (from) ensureRange(from, todayKey);
  }, [keys, weekStartKey, todayKey, ensureRange]);

  const stats = periodStats(keys, days, shift, now);
  const bars = weekHours(weekAnchor, days, todayKey, now);
  const weekTotal = bars.reduce((s, b) => s + (b.hours ?? 0), 0) * 60;

  const pendingDays = useMemo(() => {
    const out: Partial<Record<LeaveType, number>> = {};
    for (const r of leaveRequests) if (r.status === 'pending') out[r.type] = (out[r.type] ?? 0) + r.days;
    return out;
  }, [leaveRequests]);
  const upcoming = leaveRequests.filter((r) => r.to >= todayKey || r.status === 'pending').slice(0, 3);

  const exportMonth = async () => {
    setExporting(true);
    try {
      const csv = monthCsv(keys, days, user, now);
      const name = `attendance-${user.employeeId}-${toDateKey(month).slice(0, 7)}.csv`;
      await shareCsv(name, csv);
    } catch (e) {
      Alert.alert('Export failed', describeError(e));
    } finally {
      setExporting(false);
    }
  };

  const legend: [string, number, string][] = [
    ['Present', stats.presentDays, colors.primary],
    ['Late', stats.lateDays, colors.accent],
    ['Absent', stats.absentDays, colors.red],
    ['On leave', stats.leaveDays, '#9CA0AB'],
  ];

  return (
    <ScreenShell
      header={
        <ScreenTitle
          eyebrow={isCurrentMonth ? 'Your performance this month' : 'Your performance'}
          title="Monthly Report"
          right={
            <HeaderButton
              icon="download-outline"
              label={`Export ${formatMonthLong(month)} as CSV`}
              onPress={exporting ? undefined : exportMonth}
            />
          }
        />
      }>
      <Card style={styles.monthCard}>
        <MonthButton
          icon="chevron-back"
          label="Previous month"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
        />
        <AppText variant="heading" weight="extrabold" style={{ fontSize: 17 }}>
          {formatMonthLong(month)}
        </AppText>
        <MonthButton
          icon="chevron-forward"
          label="Next month"
          onPress={isCurrentMonth ? undefined : () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        />
      </Card>

      <Card style={styles.donutCard}>
        <Donut value={stats.attendanceRate} label="Attendance" />
        <View style={{ flex: 1, gap: 10 }}>
          {legend.map(([label, value, color]) => (
            <View key={label} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <AppText variant="body" weight="regular" color="#3F4048" style={{ flex: 1, fontSize: 15 }}>
                {label}
              </AppText>
              <AppText variant="body" weight="extrabold" style={{ fontSize: 15 }}>
                {value}
              </AppText>
            </View>
          ))}
        </View>
      </Card>

      <Card style={styles.block}>
        <View style={styles.rowBetween}>
          <AppText variant="heading" style={{ fontSize: 17.5 }}>
            Working Hours
          </AppText>
          <AppText variant="label" weight="regular" muted>
            {isCurrentMonth ? 'This week' : `Week of ${formatShortDate(fromDateKey(bars[0].key))}`} ·{' '}
            <AppText variant="label" weight="bold">
              {formatDuration(weekTotal)}
            </AppText>
          </AppText>
        </View>
        <WeekChart bars={bars} scaleHours={scheduledMinutes(shift) / 60 + 1} />
      </Card>

      <Card style={styles.block}>
        <View style={styles.rowBetween}>
          <AppText variant="heading" style={{ fontSize: 17.5 }}>
            Leave Balance
          </AppText>
          <Pressable
            onPress={() => setLeaveOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.requestBtn, pressed && { opacity: 0.85 }]}>
            <AppText variant="body" weight="bold" color="#fff" style={{ fontSize: 15 }}>
              Request leave
            </AppText>
          </Pressable>
        </View>
        {user.leaveBalances.map((b) => {
          const left = b.totalDays - b.usedDays;
          return (
            <View key={b.type} style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <AppText variant="body" weight="regular" color="#3F4048" style={{ fontSize: 15 }}>
                  {LEAVE_LABEL[b.type]}
                </AppText>
                <AppText variant="body" weight="extrabold" style={{ fontSize: 15 }}>
                  {left} / {b.totalDays} days left
                </AppText>
              </View>
              <ProgressBar value={b.totalDays ? left / b.totalDays : 0} height={9} />
              {pendingDays[b.type] ? (
                <AppText variant="caption" muted>
                  {pendingDays[b.type]} day{pendingDays[b.type] === 1 ? '' : 's'} waiting for approval
                </AppText>
              ) : null}
            </View>
          );
        })}
        {upcoming.length ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            <AppText variant="label" weight="bold" muted>
              Requests
            </AppText>
            {upcoming.map((r) => (
              <LeaveRow key={r.id} request={r} />
            ))}
          </View>
        ) : null}
      </Card>

      <RequestLeaveSheet
        visible={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        onSubmit={async (req) => {
          await requestLeave(req);
          if (Platform.OS !== 'web') Alert.alert('Request sent', 'Your leave request is waiting for approval.');
        }}
        todayKey={todayKey}
        shift={shift}
        balances={user.leaveBalances}
        pendingDays={pendingDays}
      />
    </ScreenShell>
  );
}

function MonthButton({ icon, label, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; onPress?: () => void }) {
  return (
    <HeaderButton
      icon={icon}
      label={label}
      onPress={onPress}
      size={40}
      color={colors.sheet}
      iconColor={onPress ? colors.text : colors.textSubtle}
    />
  );
}

function LeaveRow({ request: r }: { request: LeaveRequest }) {
  const range =
    r.from === r.to
      ? formatShortDate(fromDateKey(r.from))
      : `${formatShortDate(fromDateKey(r.from))} – ${formatShortDate(fromDateKey(r.to))}`;
  return (
    <View style={styles.leaveRow}>
      <View style={{ flex: 1 }}>
        <AppText variant="body" weight="bold">
          {range}
        </AppText>
        <AppText variant="caption" muted>
          {LEAVE_LABEL[r.type]} · {r.days} day{r.days === 1 ? '' : 's'}
          {r.reason ? ` · ${r.reason}` : ''}
        </AppText>
      </View>
      <Badge label={r.status[0].toUpperCase() + r.status.slice(1)} tone={STATUS_TONE[r.status]} variant="soft" />
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  monthCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 7,
    borderRadius: 26,
  },
  donutCard: { flexDirection: 'row', alignItems: 'center', gap: 22, padding: 18, borderRadius: 26 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  dot: { width: 11, height: 11, borderRadius: 6 },
  block: { padding: 16, paddingHorizontal: 16, gap: 14, borderRadius: 26 },
  requestBtn: {
    backgroundColor: colors.ink,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  leaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.field,
    borderRadius: 16,
    padding: 12,
  },
});
