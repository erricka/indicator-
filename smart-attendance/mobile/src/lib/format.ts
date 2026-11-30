import type { DayStatus } from '@/lib/api/types';
import type { Tone } from '@/components/ui/kit';

const pad = (n: number) => String(n).padStart(2, '0');

/** Company timezone: times are shown as the office sees them, wherever the phone is set. */
let displayTimezone: string | undefined;
export function setDisplayTimezone(tz: string | undefined) {
  displayTimezone = tz;
}
const inTz = (opts: Intl.DateTimeFormatOptions) => {
  if (!displayTimezone) return opts;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: displayTimezone });
    return { ...opts, timeZone: displayTimezone };
  } catch {
    return opts;
  }
};
/** Today's date (YYYY-MM-DD) in the company timezone. */
export function companyToday() {
  const parts = new Intl.DateTimeFormat('en-CA', inTz({ year: 'numeric', month: '2-digit', day: '2-digit' })).format(new Date());
  return parts.slice(0, 10);
}
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export const fmt = {
  time12(hhmm: string) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  },
  clock: (iso: string) => new Date(iso).toLocaleTimeString('en-US', inTz({ hour: 'numeric', minute: '2-digit' })),
  dayLabel: (s: string) => parseDate(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }),
  dayShort: (s: string) => parseDate(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
  day: (s: string) => parseDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
  range: (a: string, b: string) => (a === b ? fmt.dayShort(a) : `${fmt.day(a)} – ${fmt.day(b)}`),
  month: (key: string) => parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
  /** 465 → "7 hours 45 minutes" (the design's wording). */
  long(min: number) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    const hs = h ? `${h} ${h === 1 ? 'hour' : 'hours'}` : '';
    const ms = m || !h ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '';
    return [hs, ms].filter(Boolean).join(' ');
  },
  hours: (min: number) => `${Math.round(min / 60)}h`,
  short(min: number) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
  },
  days: (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))} ${n === 1 ? 'day' : 'days'}`,
  ago(iso: string) {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'Just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  },
};

export function greeting(d = new Date()) {
  const h = Number(d.toLocaleTimeString('en-GB', inTz({ hour: '2-digit', hour12: false })).slice(0, 2)) % 24;
  return h < 12 ? 'Good Morning!' : h < 17 ? 'Good Afternoon!' : 'Good Evening!';
}

export const STATUS: Record<DayStatus, { label: string; tone: Tone }> = {
  present: { label: 'On time', tone: 'green' },
  late: { label: 'Late', tone: 'amber' },
  early: { label: 'Left early', tone: 'amber' },
  incomplete: { label: 'Missing punch', tone: 'amber' },
  in_progress: { label: 'Working', tone: 'blue' },
  absent: { label: 'Absent', tone: 'red' },
  not_yet: { label: 'Not yet', tone: 'gray' },
  leave: { label: 'Leave', tone: 'purple' },
  holiday: { label: 'Holiday', tone: 'blue' },
  weekend: { label: 'Weekend', tone: 'gray' },
  day_off: { label: 'Day off', tone: 'gray' },
  rest_day_work: { label: 'Rest-day work', tone: 'blue' },
  upcoming: { label: 'Upcoming', tone: 'gray' },
};

export const REQUEST_TONE = { pending: 'amber', approved: 'green', rejected: 'red', cancelled: 'gray' } as const;
