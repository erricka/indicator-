import type { Session, Today } from '@/lib/api/types';

import { checkinRule, remainingMinutes, sessionSpan, sessionViews, workDayMinutes } from '@/lib/attendance';

/** A moment given as Phnom Penh wall-clock time (UTC+7). */
const pp = (local: string) => new Date(`${local}:00+07:00`);

const night: Session = { timetable_id: 3, name: 'Night Shift', start: '19:00', end: '05:00', overnight: true, in: null, out: null };
const punch = (at: string, type: 'in' | 'out') => ({ id: 1, type, at: pp(at).toISOString(), status: 'normal', offset_minutes: 0, mode: 'office', source: 'app', verified_by: 'gps', location: 1, distance_meters: 10 });

function today(overrides: Partial<Today> & { sessions: Session[] }): Today {
  return {
    date: '2026-12-07', working: true, reason: null, holiday: null, shift: { id: 2, name: 'Night Shift' },
    extra_punches: [], next: null, worked_minutes: 0,
    rules: { verification: 'gps_or_ip', allowed_modes: ['office'], require_selfie: false, max_gps_accuracy_meters: 50 },
    locations: [], server_time: '', timezone: 'Asia/Phnom_Penh',
    ...overrides,
  } as Today;
}

describe('night shift 19:00–05:00', () => {
  test('an overnight session ends the next morning', () => {
    expect(sessionSpan(night)).toEqual({ start: 1140, end: 1740 });
    // Also without the server's flag, from the times alone.
    expect(sessionSpan({ start: '19:00', end: '05:00' })).toEqual({ start: 1140, end: 1740 });
    expect(sessionSpan({ start: '08:00', end: '12:00' })).toEqual({ start: 480, end: 720 });
  });

  test('after midnight the clock keeps counting on the shift’s own day', () => {
    const t = today({ sessions: [night] });
    expect(workDayMinutes(t, pp('2026-12-07T21:00'))).toBe(1260);
    expect(workDayMinutes(t, pp('2026-12-08T02:30'))).toBe(1590);
  });

  test('clock-in is offered from 18:00 and right through the night', () => {
    const next = { type: 'in' as const, timetable_id: 3, label: 'Clock In · Night Shift', open: true, opens_at: '2026-12-07T18:00:00+07:00', closes_at: '2026-12-08T05:00:00+07:00', scheduled_at: '2026-12-07T19:00:00+07:00' };
    for (const at of ['2026-12-07T18:30', '2026-12-07T23:59', '2026-12-08T01:00']) {
      const [view] = sessionViews(today({ sessions: [night], next }), pp(at));
      expect(view.state).toBe('in');
      expect(view.actionable).toBe(true);
    }
  });

  test('a clocked-in night shows progress and the time left until 05:00', () => {
    const s = { ...night, in: punch('2026-12-07T19:00', 'in') } as Session;
    const next = { type: 'out' as const, timetable_id: 3, label: 'Clock Out · Night Shift', open: true, opens_at: null, closes_at: '2026-12-08T09:00:00+07:00', scheduled_at: '2026-12-08T05:00:00+07:00' };
    const t = today({ sessions: [s], next });

    const [evening] = sessionViews(t, pp('2026-12-07T21:30'));
    expect(evening.state).toBe('out');
    expect(evening.actionable).toBe(true);
    expect(evening.progress).toBeCloseTo(150 / 600);
    expect(remainingMinutes(t, s, pp('2026-12-07T21:30'))).toBe(450);

    const [lateNight] = sessionViews(t, pp('2026-12-08T03:00'));
    expect(lateNight.progress).toBeCloseTo(480 / 600);
    expect(remainingMinutes(t, s, pp('2026-12-08T03:00'))).toBe(120);
    expect(remainingMinutes(t, s, pp('2026-12-08T06:00'))).toBe(0);
  });

  test('before the shift starts the whole 10 hours remain', () => {
    expect(remainingMinutes(today({ sessions: [night] }), night, pp('2026-12-07T15:00'))).toBe(600);
  });

  test('a night with no clock-in is only called missed once it is over the next morning', () => {
    const t = today({ sessions: [night], next: null });
    expect(sessionViews(t, pp('2026-12-08T03:00'))[0].state).toBe('waiting');
    expect(sessionViews(t, pp('2026-12-08T05:30'))[0].state).toBe('missed');
  });
});

describe('day shift is unchanged', () => {
  const morning: Session = { timetable_id: 1, name: 'Morning', start: '08:00', end: '12:00', in: null, out: null };
  test('missed after the end, remaining time during the session', () => {
    const t = today({ date: '2026-12-07', sessions: [morning] });
    expect(sessionViews(t, pp('2026-12-07T12:30'))[0].state).toBe('missed');
    expect(remainingMinutes(t, morning, pp('2026-12-07T10:00'))).toBe(120);
  });
});

describe('check-in methods', () => {
  test('older servers: the single choice means the same thing', () => {
    expect(checkinRule({ verification: 'gps_or_ip' })).toMatchObject({ methods: ['gps', 'ip'], networkAlone: true, qrOffered: false, qrRequired: false });
    expect(checkinRule({ verification: 'gps_and_ip' })).toMatchObject({ requireAll: true, networkAlone: false });
    expect(checkinRule({ verification: 'qr' })).toMatchObject({ qrOffered: true, qrRequired: true, qrAlternative: false });
  });

  test('GPS or QR: the QR button is offered but not required', () => {
    expect(checkinRule({ verification: 'gps', methods: ['gps', 'qr'], require_all: false })).toMatchObject({ qrOffered: true, qrRequired: false, qrAlternative: true, networkAlone: false });
  });

  test('all of GPS, Wi-Fi and QR: QR required, Wi-Fi alone is not enough', () => {
    expect(checkinRule({ verification: 'qr', methods: ['gps', 'ip', 'qr'], require_all: true })).toMatchObject({ qrRequired: true, networkAlone: false, qrAlternative: false });
  });

  test('Wi-Fi or QR: location may be off', () => {
    expect(checkinRule({ verification: 'ip', methods: ['ip', 'qr'], require_all: false })).toMatchObject({ networkAlone: true, qrRequired: false, qrAlternative: true });
  });
});
