import { lang, tr, formatDate } from './i18n';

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
  day: (s: string) => formatDate(parse(s), { day: 'numeric', month: 'short' }),
  dayLong: (s: string) => formatDate(parse(s), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  dayShort: (s: string) => formatDate(parse(s), { weekday: 'short', day: 'numeric', month: 'short' }),
  dateLabel: (s: string) => {
    const out = formatDate(parse(s), { day: '2-digit', month: 'long', year: 'numeric' });
    return lang === 'km' ? out : out.replace(/ (\w+) /, ', $1 ');
  },
  month: (key: string) => formatDate(parse(`${key}-01`), { month: 'long', year: 'numeric' }),
  weekday: (s: string) => formatDate(parse(s), { weekday: 'long' }),
  range: (a: string, b: string) => (a === b ? fmt.dayShort(a) : `${fmt.day(a)} – ${fmt.day(b)} ${parse(b).getFullYear()}`),
  ago(isoString: string) {
    const s = Math.round((Date.now() - new Date(isoString).getTime()) / 1000);
    if (s < 60) return tr('just now');
    if (s < 3600) return tr('{n}m ago', { n: Math.floor(s / 60) });
    if (s < 86400) return tr('{n}h ago', { n: Math.floor(s / 3600) });
    if (s < 86400 * 7) return tr('{n}d ago', { n: Math.floor(s / 86400) });
    return formatDate(new Date(isoString), { day: 'numeric', month: 'short' });
  },
  /** 485 → "8h 5m", 480 → "8 Hours" (the design's wording). */
  hours(min: number) {
    if (min <= 0) return tr('{h}h', { h: 0 });
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (m === 0) return h === 1 ? tr('1 Hour') : tr('{h} Hours', { h });
    return h === 0 ? tr('{m}m', { m }) : tr('{h}h {m}m', { h, m });
  },
  hm: (min: number) => `${Math.floor(min / 60)}:${pad(min % 60)}`,
  days: (n: number) => tr(n === 1 ? '{n} day' : '{n} days', { n: Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '') }),
  two: (n: number) => pad(n),
  time12(hhmm: string) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  },
};

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((d) => formatDate(new Date(2026, 10, 29 + d), { weekday: 'long' }));
