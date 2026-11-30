const pad = (n: number) => String(n).padStart(2, '0');

export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const startOfWeek = (d: Date, weekStartsOn = 1) => addDays(d, -((d.getDay() - weekStartsOn + 7) % 7));
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export const fmt = {
  day: (s: string) => parse(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
  dayLong: (s: string) => parse(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  dayShort: (s: string) => parse(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
  dateLabel: (s: string) => parse(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).replace(/ (\w+) /, ', $1 '),
  month: (key: string) => parse(`${key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
  weekday: (s: string) => parse(s).toLocaleDateString('en-GB', { weekday: 'long' }),
  range: (a: string, b: string) => (a === b ? fmt.dayShort(a) : `${fmt.day(a)} – ${fmt.day(b)} ${parse(b).getFullYear()}`),
  ago(isoString: string) {
    const s = Math.round((Date.now() - new Date(isoString).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
    return new Date(isoString).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  },
  /** 485 → "8h 5m", 480 → "8 Hours" (the design's wording). */
  hours(min: number) {
    if (min <= 0) return '0h';
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (m === 0) return h === 1 ? '1 Hour' : `${h} Hours`;
    return h === 0 ? `${m}m` : `${h}h ${m}m`;
  },
  hm: (min: number) => `${Math.floor(min / 60)}:${pad(min % 60)}`,
  days: (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} ${n === 1 ? 'day' : 'days'}`,
  two: (n: number) => pad(n),
  time12(hhmm: string) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  },
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
