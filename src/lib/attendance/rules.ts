import type { AttendanceDay, WorkShift } from '@/lib/api/types';
import { atTime, fromDateKey, minutesBetween, parseHm } from '@/lib/time';

export type DayPhase = 'not_started' | 'working' | 'on_break' | 'finished';

export function dayPhase(day: AttendanceDay | null | undefined): DayPhase {
  if (!day?.checkIn) return 'not_started';
  if (day.checkOut) return 'finished';
  const last = day.breaks[day.breaks.length - 1];
  return last && last.end == null ? 'on_break' : 'working';
}

export function activeBreak(day: AttendanceDay | null | undefined) {
  const last = day?.breaks[day.breaks.length - 1];
  return last && last.end == null ? last : null;
}

/** Paid minutes the shift expects: shift length minus the break allowance. */
export function scheduledMinutes(shift: WorkShift): number {
  return Math.max(0, parseHm(shift.end) - parseHm(shift.start) - shift.breakMinutes);
}

export function isWorkDay(date: Date, shift: WorkShift): boolean {
  return shift.workDays.includes(date.getDay());
}

/** Minutes spent on breaks; an open break counts up to `now` (or check-out). */
export function breakMinutes(day: AttendanceDay, now: Date): number {
  const cap = day.checkOut ? new Date(day.checkOut.at) : now;
  return day.breaks.reduce((sum, b) => {
    const end = b.end ? new Date(b.end) : cap;
    return sum + Math.max(0, minutesBetween(new Date(b.start), end));
  }, 0);
}

/** Minutes worked: check-in → check-out (or `now` while working), minus breaks. */
export function workedMinutes(day: AttendanceDay | null | undefined, now: Date): number {
  if (!day?.checkIn) return 0;
  const end = day.checkOut ? new Date(day.checkOut.at) : now;
  const gross = minutesBetween(new Date(day.checkIn.at), end);
  return Math.max(0, gross - breakMinutes(day, now));
}

export function overtimeMinutes(day: AttendanceDay | null | undefined, shift: WorkShift, now: Date): number {
  return Math.max(0, workedMinutes(day, now) - scheduledMinutes(shift));
}

export type PunchStatus = {
  kind: 'early' | 'on_time' | 'late' | 'overtime';
  /** Minutes before (negative) or after (positive) the scheduled time. */
  offsetMinutes: number;
  /** Short badge label, e.g. "On time". */
  label: string;
  /** Longer note, e.g. "12 min early". */
  note: string;
};

function amount(mins: number): string {
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} Min`;
}

function offsetNote(offset: number): string {
  const mins = Math.round(Math.abs(offset));
  if (mins === 0) return 'Right on time';
  return `${amount(mins)} ${offset < 0 ? 'early' : 'late'}`;
}

/** Check-in is on time up to `graceMinutes` after shift start; arriving early is fine. */
export function checkInStatus(at: Date, shift: WorkShift): PunchStatus {
  const offset = minutesBetween(atTime(at, shift.start), at);
  const late = offset > shift.graceMinutes;
  return {
    kind: late ? 'late' : 'on_time',
    offsetMinutes: offset,
    label: late ? 'Late' : 'On time',
    note: offsetNote(offset),
  };
}

/** Leaving before shift end is an early leave; every minute after the end is overtime. */
export function checkOutStatus(at: Date, shift: WorkShift): PunchStatus {
  const offset = minutesBetween(atTime(at, shift.end), at);
  const mins = Math.round(Math.abs(offset));
  if (offset < 0 && mins > 0) {
    return { kind: 'early', offsetMinutes: offset, label: 'Early leave', note: `Left ${amount(mins)} early` };
  }
  if (mins >= 1) {
    const short = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
    return { kind: 'overtime', offsetMinutes: offset, label: 'Overtime', note: `Overtime ${short}` };
  }
  return { kind: 'on_time', offsetMinutes: offset, label: 'On time', note: 'Right on time' };
}

/** Breaks are expected from `breakStart` onward; starting earlier is flagged "Too early". */
export function breakStatus(at: Date, shift: WorkShift): PunchStatus {
  const offset = minutesBetween(atTime(at, shift.breakStart), at);
  if (offset < -5) {
    return { kind: 'early', offsetMinutes: offset, label: 'Too early', note: offsetNote(offset) };
  }
  return { kind: 'on_time', offsetMinutes: offset, label: 'On time', note: offsetNote(offset) };
}

export type DaySummaryStatus = 'present' | 'late' | 'absent' | 'leave' | 'in_progress' | 'day_off' | 'upcoming';

export function daySummaryStatus(
  dateKey: string,
  day: AttendanceDay | null | undefined,
  shift: WorkShift,
  now: Date,
): DaySummaryStatus {
  const date = fromDateKey(dateKey);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (day?.checkIn) {
    if (!day.checkOut && date.getTime() === todayStart.getTime()) return 'in_progress';
    return checkInStatus(new Date(day.checkIn.at), shift).kind === 'late' ? 'late' : 'present';
  }
  if (!isWorkDay(date, shift)) return 'day_off';
  if (day?.leave) return 'leave';
  if (date.getTime() >= todayStart.getTime()) return 'upcoming';
  return 'absent';
}

export const SUMMARY_LABEL: Record<DaySummaryStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'On leave',
  in_progress: 'In progress',
  day_off: 'Day off',
  upcoming: 'Upcoming',
};

export type PeriodStats = {
  /** Days attended, late days included. */
  presentDays: number;
  lateDays: number;
  absentDays: number;
  leaveDays: number;
  /** Scheduled working days so far, leave excluded. */
  workingDays: number;
  /** Present ÷ working days. */
  attendanceRate: number | null;
  onTimeRate: number | null;
  averageWorkedMinutes: number | null;
  overtimeMinutes: number;
};

/** Aggregates for a date range (e.g. this month) from the days the backend returned. */
export function periodStats(
  dateKeys: string[],
  days: Map<string, AttendanceDay>,
  shift: WorkShift,
  now: Date,
): PeriodStats {
  let present = 0;
  let late = 0;
  let absent = 0;
  let leave = 0;
  let worked = 0;
  let finished = 0;
  let overtime = 0;
  for (const key of dateKeys) {
    const day = days.get(key);
    const status = daySummaryStatus(key, day, shift, now);
    if (status === 'present' || status === 'late' || status === 'in_progress') present++;
    if (status === 'late') late++;
    if (status === 'absent') absent++;
    if (status === 'leave') leave++;
    if (day?.checkIn && day.checkOut) {
      finished++;
      worked += workedMinutes(day, now);
      overtime += overtimeMinutes(day, shift, now);
    }
  }
  const workingDays = present + absent;
  return {
    presentDays: present,
    lateDays: late,
    absentDays: absent,
    leaveDays: leave,
    workingDays,
    attendanceRate: workingDays === 0 ? null : present / workingDays,
    onTimeRate: present === 0 ? null : (present - late) / present,
    averageWorkedMinutes: finished === 0 ? null : worked / finished,
    overtimeMinutes: overtime,
  };
}

export type TimelineEvent = {
  id: string;
  type: 'check_in' | 'check_out' | 'break_start' | 'break_end';
  at: Date;
  date: string;
  areaName?: string;
  status: PunchStatus | null;
};

/** Flattens a day into the punch events shown in "Recent activity" / "Result by date". */
export function dayEvents(day: AttendanceDay, shift: WorkShift): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  if (day.checkIn) {
    const at = new Date(day.checkIn.at);
    events.push({ id: `${day.date}-in`, type: 'check_in', at, date: day.date, areaName: day.checkIn.areaName, status: checkInStatus(at, shift) });
  }
  day.breaks.forEach((b, i) => {
    const start = new Date(b.start);
    events.push({ id: `${day.date}-b${i}s`, type: 'break_start', at: start, date: day.date, status: breakStatus(start, shift) });
    if (b.end) {
      events.push({ id: `${day.date}-b${i}e`, type: 'break_end', at: new Date(b.end), date: day.date, status: null });
    }
  });
  if (day.checkOut) {
    const at = new Date(day.checkOut.at);
    events.push({ id: `${day.date}-out`, type: 'check_out', at, date: day.date, areaName: day.checkOut.areaName, status: checkOutStatus(at, shift) });
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
}
