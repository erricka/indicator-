import type { AttendanceDay, StaffProfile } from '@/lib/api/types';
import { addDays, dayShortName, fromDateKey, startOfWeek, toDateKey } from '@/lib/time';

import { breakMinutes, daySummaryStatus, overtimeMinutes, SUMMARY_LABEL, workedMinutes } from './rules';

/** Every date key of the month containing `month`, up to and including `lastKey`. */
export function monthKeys(month: Date, lastKey: string): string[] {
  const keys: string[] = [];
  for (let d = new Date(month.getFullYear(), month.getMonth(), 1); d.getMonth() === month.getMonth(); d = addDays(d, 1)) {
    const k = toDateKey(d);
    if (k > lastKey) break;
    keys.push(k);
  }
  return keys;
}

export type WeekBar = { key: string; letter: string; hours: number | null; isToday: boolean };

/**
 * Worked hours per day of the week containing `anchor`, Monday first. Future
 * days are null so the chart can draw them as empty stubs.
 */
export function weekHours(anchor: Date, days: Map<string, AttendanceDay>, todayKey: string, now: Date): WeekBar[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i);
    const key = toDateKey(d);
    return {
      key,
      letter: dayShortName(d)[0],
      hours: key > todayKey ? null : workedMinutes(days.get(key), now) / 60,
      isToday: key === todayKey,
    };
  });
}

const hm = (iso: string | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const duration = (mins: number) => `${Math.floor(mins / 60)}:${String(Math.round(mins % 60)).padStart(2, '0')}`;
const cell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per day of the month (to date), ready for Excel / Google Sheets. */
export function monthCsv(
  keys: string[],
  days: Map<string, AttendanceDay>,
  user: StaffProfile,
  now: Date,
): string {
  const header = ['Date', 'Day', 'Status', 'Check in', 'Check out', 'Break (min)', 'Worked (h:mm)', 'Overtime (min)', 'Mode', 'Location'];
  const rows = keys.map((key) => {
    const day = days.get(key);
    const status = daySummaryStatus(key, day, user.shift, now);
    const worked = day?.checkIn ? workedMinutes(day, now) : 0;
    return [
      key,
      dayShortName(fromDateKey(key)),
      SUMMARY_LABEL[status],
      hm(day?.checkIn?.at),
      hm(day?.checkOut?.at),
      day?.checkIn ? Math.round(breakMinutes(day, now)) : '',
      day?.checkIn ? duration(worked) : '',
      day?.checkOut ? Math.round(overtimeMinutes(day, user.shift, now)) : '',
      day?.checkIn?.mode ?? '',
      day?.checkIn?.areaName ?? '',
    ];
  });
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
