import type { ClockState } from '@/components/attendance/ClockButton';
import type { CheckinMethod, Session, Today } from '@/lib/api/types';

import { fmt } from './format';
import { tr } from './i18n';

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes since midnight in the company's timezone (the device may be elsewhere). */
export function companyMinutes(timezone: string, now = new Date()) {
  try {
    const [h, m] = now.toLocaleTimeString('en-GB', { timeZone: timezone, hour12: false }).split(':').map(Number);
    return (h % 24) * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

/** The company's calendar date (YYYY-MM-DD) right now. */
export function companyDate(timezone: string, now = new Date()) {
  try {
    return now.toLocaleDateString('en-CA', { timeZone: timezone });
  } catch {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

/**
 * Minutes since midnight of the work day being shown. After midnight during a
 * night shift (the server keeps yesterday's date until it is clocked out) this
 * runs past 1440, so it compares directly with sessionSpan().
 */
export function workDayMinutes(today: Pick<Today, 'date' | 'timezone'>, now = new Date()) {
  const min = companyMinutes(today.timezone, now);
  const days = Math.round((Date.parse(companyDate(today.timezone, now)) - Date.parse(today.date)) / 86_400_000);
  return min + (Number.isFinite(days) ? days : 0) * 1440;
}

/** Start and end in minutes from the work day's midnight; an overnight session ends after 1440. */
export function sessionSpan(session: Pick<Session, 'start' | 'end' | 'overnight'>) {
  const start = toMin(session.start);
  let end = toMin(session.end);
  if (session.overnight || end <= start) end += 1440;
  return { start, end };
}

export type SessionView = { session: Session; state: ClockState; subtitle: string; progress: number | null; actionable: boolean };

/** How each session's round button should look right now. */
export function sessionViews(today: Today, now = new Date()): SessionView[] {
  const nowMin = workDayMinutes(today, now);
  return today.sessions.map((s, i) => {
    const label = tr('Shift {n} · {name}', { n: i + 1, name: tr(s.name) });
    const { start, end } = sessionSpan(s);
    const isNext = today.next?.timetable_id === s.timetable_id;
    if (s.in && s.out) return { session: s, state: 'done', subtitle: `${fmt.clock(s.in.at)} – ${fmt.clock(s.out.at)}`, progress: null, actionable: false };
    if (s.in && !s.out) {
      const progress = Math.min(1, Math.max(0, (nowMin - start) / Math.max(1, end - start)));
      return { session: s, state: 'out', subtitle: label, progress, actionable: isNext && today.next?.type === 'out' };
    }
    if (isNext && today.next?.type === 'in') {
      if (today.next.open) return { session: s, state: 'in', subtitle: label, progress: null, actionable: true };
      const opens = today.next.opens_at ? fmt.clock(today.next.opens_at) : fmt.time12(s.start);
      return { session: s, state: 'waiting', subtitle: tr('Opens {time}', { time: opens }), progress: null, actionable: true };
    }
    if (nowMin > end) return { session: s, state: 'missed', subtitle: tr('{name} · no check-in', { name: tr(s.name) }), progress: null, actionable: false };
    return { session: s, state: 'waiting', subtitle: `${tr(s.name)} · ${fmt.time12(s.start)}`, progress: null, actionable: false };
  });
}

/** "Remaining time of recent shift" for the card under the button. */
export function remainingMinutes(today: Today, session: Session, now = new Date()) {
  const nowMin = workDayMinutes(today, now);
  const { start, end } = sessionSpan(session);
  if (nowMin < start) return end - start;
  return Math.max(0, end - nowMin);
}

export function minutesUntil(iso: string | null, now = new Date()) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 60000));
}

/**
 * What an office clock-in needs, from the company's check-in settings. Servers before
 * multiple methods only send the single `verification` choice; it means the same thing.
 */
export function checkinRule(rules: Pick<Today['rules'], 'verification' | 'methods' | 'require_all'> | undefined) {
  const legacy: Record<string, [CheckinMethod[], boolean]> = {
    gps: [['gps'], false], ip: [['ip'], false], gps_or_ip: [['gps', 'ip'], false], gps_and_ip: [['gps', 'ip'], true], qr: [['qr'], false],
  };
  const [methods, requireAll] = rules?.methods?.length ? [rules.methods, !!rules.require_all] : legacy[rules?.verification ?? 'gps_or_ip'] ?? legacy.gps_or_ip;
  const has = (m: CheckinMethod) => methods.includes(m);
  return {
    methods,
    requireAll,
    /** The office Wi-Fi alone is enough (so location may be off). */
    networkAlone: has('ip') && !requireAll,
    /** Show a "Scan site QR" button. */
    qrOffered: has('qr'),
    /** Clock-in is not possible without scanning the QR code. */
    qrRequired: has('qr') && (requireAll || (!has('gps') && !has('ip'))),
    /** Scanning the QR code is another way in when out of range. */
    qrAlternative: has('qr') && !requireAll && (has('gps') || has('ip')),
  };
}
