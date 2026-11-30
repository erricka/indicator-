import { demoProfile } from '@/lib/api/mock/seed';
import type { AttendanceDay, Punch } from '@/lib/api/types';
import { monthCsv, monthKeys, weekHours } from '@/lib/attendance/report';

const user = demoProfile({ latitude: 0, longitude: 0 }); // shift 08:00–17:00, Mon–Fri
const punch = (d: Date, areaName = 'Main Office'): Punch => ({
  at: d.toISOString(),
  location: { latitude: 0, longitude: 0, accuracy: 5, mocked: false, timestamp: d.getTime() },
  mode: 'office',
  verification: 'biometric',
  areaId: 'a',
  areaName,
  distanceMeters: 5,
});
const d = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

const days = new Map<string, AttendanceDay>([
  [
    '2026-11-23',
    {
      date: '2026-11-23',
      checkIn: punch(d(23, 7, 52)),
      checkOut: punch(d(23, 17, 6)),
      breaks: [{ start: d(23, 12).toISOString(), end: d(23, 12, 45).toISOString() }],
    },
  ],
  ['2026-11-24', { date: '2026-11-24', checkIn: null, checkOut: null, breaks: [], leave: 'annual' }],
  [
    '2026-11-26',
    { date: '2026-11-26', checkIn: punch(d(26, 8, 30), 'Site "B", Gate 2'), checkOut: null, breaks: [] },
  ],
]);
const now = d(26, 12, 30);

describe('monthKeys', () => {
  it('stops at the last key and the month end', () => {
    expect(monthKeys(d(10, 0), '2026-11-03')).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
    expect(monthKeys(d(10, 0), '2027-01-01')).toHaveLength(30);
  });
});

describe('weekHours', () => {
  it('gives worked hours Monday first, with future days empty', () => {
    const bars = weekHours(d(26, 0), days, '2026-11-26', now);
    expect(bars.map((b) => b.letter).join('')).toBe('MTWTFSS');
    expect(bars[0].hours).toBeCloseTo((554 - 45) / 60); // 07:52 → 17:06 minus a 45 min break
    expect(bars[1].hours).toBe(0);
    expect(bars[3]).toMatchObject({ isToday: true });
    expect(bars[3].hours).toBeCloseTo(4);
    expect(bars[4].hours).toBeNull();
  });
});

describe('monthCsv', () => {
  it('writes one quoted, spreadsheet-safe row per day', () => {
    const csv = monthCsv(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'], days, user, now);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('Date,Day,Status,Check in,Check out,Break (min),Worked (h:mm),Overtime (min),Mode,Location');
    expect(lines[1]).toBe('2026-11-23,Mon,Present,07:52,17:06,45,8:29,29,office,Main Office');
    expect(lines[2]).toBe('2026-11-24,Tue,On leave,,,,,,,');
    expect(lines[3]).toBe('2026-11-25,Wed,Absent,,,,,,,');
    // Today, still checked in.
    expect(lines[4]).toBe('2026-11-26,Thu,In progress,08:30,,0,4:00,,office,"Site ""B"", Gate 2"');
  });
});
