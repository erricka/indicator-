import type { DayStatus } from '@/lib/api/types';
import { getLang, tr, formatDate } from '@/lib/i18n';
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
  /** The current time in the company timezone, split for the big clock: { time: '08:52', period: 'AM' }. */
  clockParts(d: Date) {
    const parts = new Intl.DateTimeFormat('en-US', inTz({ hour: '2-digit', minute: '2-digit', hour12: true })).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return { time: `${get('hour')}:${get('minute')}`, period: get('dayPeriod').toUpperCase() };
  },
  /** Today's date as the office sees it, e.g. "Thursday, Nov 26 2026". */
  today(d: Date) {
    const day = new Intl.DateTimeFormat('en-CA', inTz({ year: 'numeric', month: '2-digit', day: '2-digit' })).format(d);
    const local = parseDate(day);
    if (getLang() === 'km') return formatDate(local, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return `${formatDate(local, { weekday: 'long' })}, ${formatDate(local, { month: 'short' })} ${local.getDate()} ${local.getFullYear()}`;
  },
  clock: (iso: string) => new Date(iso).toLocaleTimeString(getLang() === 'km' ? 'km-KH' : 'en-US', inTz({ hour: 'numeric', minute: '2-digit' })),
  dayLabel: (s: string) => formatDate(parseDate(s), { weekday: 'long', day: 'numeric', month: 'short' }),
  dayShort: (s: string) => formatDate(parseDate(s), { weekday: 'short', day: 'numeric', month: 'short' }),
  day: (s: string) => formatDate(parseDate(s), { day: 'numeric', month: 'short' }),
  range: (a: string, b: string) => (a === b ? fmt.dayShort(a) : `${fmt.day(a)} – ${fmt.day(b)}`),
  month: (key: string) => formatDate(parseDate(`${key}-01`), { month: 'long', year: 'numeric' }),
  /** 465 → "7 hours 45 minutes" (the design's wording). */
  long(min: number) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    const hs = h ? tr(h === 1 ? '{n} hour' : '{n} hours', { n: h }) : '';
    const ms = m || !h ? tr(m === 1 ? '{n} minute' : '{n} minutes', { n: m }) : '';
    return [hs, ms].filter(Boolean).join(' ');
  },
  hours: (min: number) => tr('{n}h', { n: Math.round(min / 60) }),
  short(min: number) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? (m ? tr('{h}h {m}m', { h, m }) : tr('{n}h', { n: h })) : tr('{n}m', { n: m });
  },
  days: (n: number) => tr(n === 1 ? '{n} day' : '{n} days', { n: Number.isInteger(n) ? n : Number(n.toFixed(2)) }),
  ago(iso: string) {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return tr('Just now');
    if (s < 3600) return tr('{n} min ago', { n: Math.floor(s / 60) });
    if (s < 86400) return tr('{n} h ago', { n: Math.floor(s / 3600) });
    return formatDate(new Date(iso), { day: 'numeric', month: 'short' });
  },
};

export function greeting(d = new Date()) {
  const h = Number(d.toLocaleTimeString('en-GB', inTz({ hour: '2-digit', hour12: false })).slice(0, 2)) % 24;
  return tr(h < 12 ? 'Good Morning!' : h < 17 ? 'Good Afternoon!' : 'Good Evening!');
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
  not_started: { label: 'Not started yet', tone: 'gray' },
};

export const REQUEST_TONE = { pending: 'amber', approved: 'green', rejected: 'red', cancelled: 'gray' } as const;
