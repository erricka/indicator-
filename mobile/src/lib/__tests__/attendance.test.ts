import type { Session, Today } from '../api/types';
import { currentSessionView, remainingMinutes } from '../attendance';

jest.mock('../i18n', () => ({ tr: (text: string) => text }));

const morning: Session = { timetable_id: 1, name: 'Morning', start: '08:00', end: '12:00', in: null, out: null };
const afternoon: Session = { timetable_id: 2, name: 'Afternoon', start: '13:00', end: '17:00', in: null, out: null };
const overnight: Session = { timetable_id: 3, name: 'Night', start: '22:00', end: '05:00', in: null, out: null };
const date = '2026-12-02';
const action = (id: number | null, type: 'in' | 'out', open = true): NonNullable<Today['next']> =>
  ({ timetable_id: id, type, open, label: '', opens_at: null, closes_at: null, scheduled_at: null });
const today = (sessions: Session[], next: Today['next']): Today => ({
  date, timezone: 'Asia/Phnom_Penh', sessions, next,
  working: true, reason: null, holiday: null, shift: null, extra_punches: [], locations: [], worked_minutes: 0,
  server_time: date + 'T08:00:00+07:00',
  rules: { verification: 'gps', allowed_modes: ['office'], require_selfie: false, max_gps_accuracy_meters: 50 },
});

it('follows the API from morning checkout to afternoon waiting and clock-in', () => {
  const sessions = [morning, afternoon];
  const now = new Date(date + 'T12:10:00+07:00');
  expect(currentSessionView(today(sessions, action(1, 'out')), now)).toMatchObject({ session: morning, state: 'out', progress: 1 });
  expect(currentSessionView(today(sessions, action(2, 'in', false)), now)).toMatchObject({ session: afternoon, state: 'waiting' });
  expect(currentSessionView(today(sessions, action(2, 'in')), now)).toMatchObject({ session: afternoon, state: 'in' });
});

it('does not attach an unscheduled punch to a rostered shift', () => {
  expect(currentSessionView(today([morning], action(null, 'in')))).toBeNull();
});

it('counts down to the following morning for an overnight shift', () => {
  const roster = today([overnight], action(3, 'out'));
  expect(remainingMinutes(roster, overnight, new Date(date + 'T21:00:00+07:00'))).toBe(420);
  const afterMidnight = new Date('2026-12-03T01:30:00+07:00');
  expect(remainingMinutes(roster, overnight, afterMidnight)).toBe(210);
  expect(currentSessionView(roster, afterMidnight)?.progress).toBe(0.5);
  expect(remainingMinutes(roster, overnight, new Date('2026-12-03T06:10:00+07:00'))).toBe(0);
});
