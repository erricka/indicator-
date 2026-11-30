import type { AttendanceDay, Punch, WorkShift } from '@/lib/api/types';
import {
  breakStatus,
  checkInStatus,
  checkOutStatus,
  dayEvents,
  dayPhase,
  daySummaryStatus,
  overtimeMinutes,
  periodStats,
  scheduledMinutes,
  workedMinutes,
} from '@/lib/attendance/rules';

const shift: WorkShift = {
  start: '09:00',
  end: '18:00',
  graceMinutes: 10,
  breakStart: '12:00',
  breakMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};

// Wednesday 22 July 2026, local time
const at = (hm: string, date = new Date(2026, 6, 22)) => {
  const [h, m] = hm.split(':').map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
};
const punch = (d: Date): Punch => ({
  at: d.toISOString(),
  location: { latitude: 0, longitude: 0, accuracy: 5, mocked: false, timestamp: d.getTime() },
  mode: 'office',
  verification: 'biometric',
  areaId: 'a',
  areaName: 'Office',
  distanceMeters: 10,
});
const day = (partial: Partial<AttendanceDay>): AttendanceDay => ({
  date: '2026-07-22',
  checkIn: null,
  checkOut: null,
  breaks: [],
  ...partial,
});

describe('check-in status', () => {
  it('is on time when early', () => {
    const s = checkInStatus(at('08:48'), shift);
    expect(s.kind).toBe('on_time');
    expect(s.note).toBe('12 Min early');
  });

  it('is on time within the grace period', () => {
    expect(checkInStatus(at('09:10'), shift).kind).toBe('on_time');
  });

  it('is late after the grace period', () => {
    const s = checkInStatus(at('09:22'), shift);
    expect(s.kind).toBe('late');
    expect(s.label).toBe('Late');
    expect(s.note).toBe('22 Min late');
  });

  it('formats hour-plus offsets', () => {
    expect(checkInStatus(at('10:35'), shift).note).toBe('1h 35m late');
  });
});

describe('check-out and break status', () => {
  it('flags leaving early', () => {
    expect(checkOutStatus(at('17:30'), shift).kind).toBe('early');
  });

  it('is on time exactly at shift end', () => {
    expect(checkOutStatus(at('18:00'), shift).kind).toBe('on_time');
  });

  it('counts every minute after the end as overtime', () => {
    const s = checkOutStatus(at('18:06'), shift);
    expect(s.kind).toBe('overtime');
    expect(s.note).toBe('Overtime 6m');
    expect(checkOutStatus(at('19:15'), shift).note).toBe('Overtime 1h 15m');
  });

  it('flags breaks that start too early', () => {
    expect(breakStatus(at('11:40'), shift).label).toBe('Too early');
    expect(breakStatus(at('11:57'), shift).label).toBe('On time');
  });
});

describe('worked time', () => {
  it('expects 8 hours for a 9–6 shift with an hour break', () => {
    expect(scheduledMinutes(shift)).toBe(480);
  });

  it('subtracts closed and open breaks', () => {
    const d = day({
      checkIn: punch(at('09:00')),
      breaks: [{ start: at('12:00').toISOString(), end: at('12:45').toISOString() }, { start: at('15:00').toISOString(), end: null }],
    });
    // 09:00 → 15:30 = 390 min, minus 45 min + 30 min of open break
    expect(workedMinutes(d, at('15:30'))).toBe(315);
    expect(dayPhase(d)).toBe('on_break');
  });

  it('stops counting at check-out', () => {
    const d = day({
      checkIn: punch(at('08:55')),
      checkOut: punch(at('19:00')),
      breaks: [{ start: at('12:00').toISOString(), end: at('13:00').toISOString() }],
    });
    expect(workedMinutes(d, at('23:00'))).toBe(545);
    expect(overtimeMinutes(d, shift, at('23:00'))).toBe(65);
    expect(dayPhase(d)).toBe('finished');
  });

  it('is zero before check-in', () => {
    expect(workedMinutes(day({}), at('10:00'))).toBe(0);
    expect(dayPhase(day({}))).toBe('not_started');
  });
});

describe('day summaries', () => {
  const now = at('10:00', new Date(2026, 6, 22));

  it('classifies past, present and future days', () => {
    expect(daySummaryStatus('2026-07-21', undefined, shift, now)).toBe('absent');
    expect(daySummaryStatus('2026-07-19', undefined, shift, now)).toBe('day_off'); // Sunday
    expect(daySummaryStatus('2026-07-23', undefined, shift, now)).toBe('upcoming');
    expect(daySummaryStatus('2026-07-22', day({ checkIn: punch(at('08:59')) }), shift, now)).toBe('in_progress');
    const lateDay = day({ date: '2026-07-21', checkIn: punch(at('09:30', new Date(2026, 6, 21))), checkOut: punch(at('18:00', new Date(2026, 6, 21))) });
    expect(daySummaryStatus('2026-07-21', lateDay, shift, now)).toBe('late');
    expect(daySummaryStatus('2026-07-21', day({ date: '2026-07-21', leave: 'annual' }), shift, now)).toBe('leave');
  });

  it('aggregates a period', () => {
    const d20 = new Date(2026, 6, 20);
    const d21 = new Date(2026, 6, 21);
    const days = new Map<string, AttendanceDay>([
      ['2026-07-16', day({ date: '2026-07-16', leave: 'sick' })],
      ['2026-07-20', day({ date: '2026-07-20', checkIn: punch(at('08:50', d20)), checkOut: punch(at('18:00', d20)), breaks: [] })],
      ['2026-07-21', day({ date: '2026-07-21', checkIn: punch(at('09:30', d21)), checkOut: punch(at('18:30', d21)), breaks: [] })],
    ]);
    const keys = ['2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19', '2026-07-20', '2026-07-21'];
    const stats = periodStats(keys, days, shift, now);
    expect(stats.presentDays).toBe(2);
    expect(stats.lateDays).toBe(1);
    expect(stats.absentDays).toBe(1); // Fri 17th; 18th/19th are the weekend
    expect(stats.leaveDays).toBe(1); // Thu 16th
    expect(stats.workingDays).toBe(3); // leave is not counted against attendance
    expect(stats.attendanceRate).toBeCloseTo(2 / 3);
    expect(stats.onTimeRate).toBeCloseTo(0.5);
    expect(stats.averageWorkedMinutes).toBe(545);
    expect(stats.overtimeMinutes).toBe(130);
  });
});

describe('dayEvents', () => {
  it('lists punches in time order', () => {
    const d = day({
      checkIn: punch(at('08:58')),
      checkOut: punch(at('18:02')),
      breaks: [{ start: at('12:01').toISOString(), end: at('12:55').toISOString() }],
    });
    expect(dayEvents(d, shift).map((e) => e.type)).toEqual(['check_in', 'break_start', 'break_end', 'check_out']);
  });
});
