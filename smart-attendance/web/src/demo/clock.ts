/** Company time for the demo: Asia/Phnom_Penh is UTC+7 all year (no daylight saving). */
export const TZ = 'Asia/Phnom_Penh';
const OFFSET_MS = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const local = (d = new Date()) => new Date(d.getTime() + OFFSET_MS);
export const today = () => local().toISOString().slice(0, 10);
export const nowMinutes = () => {
  const l = local();
  return l.getUTCHours() * 60 + l.getUTCMinutes();
};
export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** "2026-12-01" + 485 → "2026-12-01T08:05:00+07:00" */
export const isoAt = (date: string, min: number) => {
  let sec = Math.round(min * 60); // round once, so 59.6 s never becomes ":60"
  const days = Math.floor(sec / 86400); // 25:30 on a day is 01:30 the next (overnight sessions)
  sec -= days * 86400;
  return `${days ? addDays(date, days) : date}T${hm(Math.floor(sec / 60))}:${pad(sec % 60)}+07:00`;
};
export const isoNow = () => {
  const l = local();
  return `${l.toISOString().slice(0, 19)}+07:00`;
};
/** Minutes since local midnight for an ISO timestamp. */
export const minOf = (iso: string) => {
  const l = local(new Date(iso));
  return l.getUTCHours() * 60 + l.getUTCMinutes() + l.getUTCSeconds() / 60;
};
export const timeOf = (iso: string) => hm(Math.floor(minOf(iso)));
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const range = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
export const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
