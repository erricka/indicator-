import type { ClockState } from '@/components/attendance/ClockButton';
import type { Session, Today } from '@/lib/api/types';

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

export type SessionView = { session: Session; state: ClockState; subtitle: string; progress: number | null; actionable: boolean };

/** How each session's round button should look right now. */
export function sessionViews(today: Today, now = new Date()): SessionView[] {
  const nowMin = companyMinutes(today.timezone, now);
  return today.sessions.map((s, i) => {
    const label = tr('Shift {n} · {name}', { n: i + 1, name: tr(s.name) });
    const start = toMin(s.start);
    const end = toMin(s.end);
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
  const nowMin = companyMinutes(today.timezone, now);
  const end = toMin(session.end);
  const start = toMin(session.start);
  if (nowMin < start) return end - start;
  return Math.max(0, end - nowMin);
}

export function minutesUntil(iso: string | null, now = new Date()) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 60000));
}
