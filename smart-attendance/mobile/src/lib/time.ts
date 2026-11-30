/**
 * Small, dependency-free date helpers. All calendar maths is in the device's
 * local time zone, which is the staff member's working time zone.
 */

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date key, `YYYY-MM-DD`. */
export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a `YYYY-MM-DD` key. */
export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, days: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + days);
  return r;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Monday of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const day = startOfDay(d);
  const offset = (day.getDay() + 6) % 7; // Mon = 0 … Sun = 6
  return addDays(day, -offset);
}

export function isSameDay(a: Date, b: Date): boolean {
  return toDateKey(a) === toDateKey(b);
}

/** `"HH:mm"` → minutes after midnight. */
export function parseHm(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes after local midnight. */
export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** A `Date` on the same day as `day` at `"HH:mm"`. */
export function atTime(day: Date, hm: string): Date {
  const mins = parseHm(hm);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(mins / 60), mins % 60);
}

/** 12-hour clock split into parts so the UI can style "AM" separately: `{ time: '09:10', period: 'AM' }`. */
export function clockParts(d: Date): { time: string; period: 'AM' | 'PM' } {
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { time: `${pad(h12)}:${pad(d.getMinutes())}`, period: h < 12 ? 'AM' : 'PM' };
}

/** `"09:10 AM"` */
export function formatClock(d: Date): string {
  const { time, period } = clockParts(d);
  return `${time} ${period}`;
}

/** `"09:00"` (24 h) → `"09:00 AM"` */
export function formatHm(hm: string): string {
  const mins = parseHm(hm);
  return formatClock(new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60));
}

/** `"Wed, Jul 22 2024"` — the date style used across the design. */
export function formatLongDate(d: Date): string {
  return `${DAY_SHORT[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
}

/** `"Thursday, Nov 26 2026"` */
export function formatFullDate(d: Date): string {
  return `${DAY_LONG[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
}

/** `"November 2026"` */
export function formatMonthLong(d: Date): string {
  return `${MONTH_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/** `"Jul 22"` */
export function formatShortDate(d: Date): string {
  return `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export function dayShortName(d: Date): string {
  return DAY_SHORT[d.getDay()];
}

/** `"Jul 2024"` */
export function formatMonthYear(d: Date): string {
  return `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** `"7h 45m"`, `"45m"`, `"0m"` */
export function formatDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Hours with one decimal, trimmed: `7.5`, `8`. */
export function formatHours(totalMinutes: number): string {
  const h = Math.max(0, totalMinutes) / 60;
  return Number.isInteger(Math.round(h * 10) / 10) ? String(Math.round(h)) : h.toFixed(1);
}

export function minutesBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 60_000;
}

/** Time-of-day greeting line used on the home header. */
export function greeting(d: Date): string {
  const h = d.getHours();
  if (h < 5) return 'Working late?';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
