import type { ClockState } from '@/components/attendance/ClockButton';
import type { Session, Today } from '@/lib/api/types';

import { fmt } from './format';
import { tr } from './i18n';
import { parseHm } from './time';

function sessionEnd(session: Session) {
  const start = parseHm(session.start);
  const end = parseHm(session.end);
  return end + (end <= start ? 1440 : 0);
}

/** Minutes since midnight of the API's roster date, in the company's timezone. */
function rosterMinutes(today: Today, now: Date) {
  const [year, month, day, hour, minute] = new Intl.DateTimeFormat('en-CA', {
    timeZone: today.timezone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(now).filter((part) => part.type !== 'literal')
    .reduce<number[]>((parts, part) => {
      const index = ['year', 'month', 'day', 'hour', 'minute'].indexOf(part.type);
      if (index !== -1) parts[index] = Number(part.value);
      return parts;
    }, []);
  return (Date.UTC(year, month - 1, day) - Date.parse(today.date)) / 60_000 + hour * 60 + minute;
}

type SessionView = { session: Session; state: ClockState; subtitle: string; progress?: number };

export function currentSessionView(today: Today, now = new Date()): SessionView | null {
  const next = today.next;
  const index = next ? today.sessions.findIndex((session) => session.timetable_id === next.timetable_id) : today.sessions.length - 1;
  const session = today.sessions[index];
  if (!session) return null;
  const label = tr('Shift {n} · {name}', { n: index + 1, name: tr(session.name) });
  if (next?.type === 'out') {
    const start = parseHm(session.start);
    const progress = Math.min(1, Math.max(0, (rosterMinutes(today, now) - start) / (sessionEnd(session) - start)));
    return { session, state: 'out', subtitle: label, progress };
  }
  if (next?.open) return { session, state: 'in', subtitle: label };
  if (next) {
    const opens = next.opens_at ? fmt.clock(next.opens_at) : fmt.time12(session.start);
    return { session, state: 'waiting', subtitle: tr('Opens {time}', { time: opens }) };
  }
  if (session.in) {
    const subtitle = session.out ? `${fmt.clock(session.in.at)} – ${fmt.clock(session.out.at)}` : fmt.clock(session.in.at);
    return { session, state: 'done', subtitle };
  }
  return { session, state: 'missed', subtitle: tr('{name} · no check-in', { name: tr(session.name) }) };
}

export function remainingMinutes(today: Today, session: Session, now = new Date()) {
  return Math.max(0, sessionEnd(session) - Math.max(parseHm(session.start), rosterMinutes(today, now)));
}

export function minutesUntil(iso: string | null, now = new Date()) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 60000));
}
