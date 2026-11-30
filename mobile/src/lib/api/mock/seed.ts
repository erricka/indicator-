import type { AllowedArea, AttendanceDay, GeoPoint, LeaveRequest, Punch, StaffProfile } from '@/lib/api/types';
import { addDays, atTime, startOfDay, toDateKey } from '@/lib/time';

export const DEMO_EMPLOYEE_ID = 'KH-0241';
export const DEMO_EMAIL = 'staff@demo.app';
export const DEMO_PASSWORD = 'demo1234';

/** Deterministic PRNG so the seeded history looks the same on every install. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Offsets a point by metres north / east. */
export function offsetPoint(p: GeoPoint, northM: number, eastM: number): GeoPoint {
  return {
    latitude: p.latitude + northM / 111_320,
    longitude: p.longitude + eastM / (111_320 * Math.cos((p.latitude * Math.PI) / 180)),
  };
}

export function demoAreas(office: GeoPoint): AllowedArea[] {
  const yard = offsetPoint(office, -120, 650);
  return [
    {
      id: 'main-office',
      name: 'Main Office - Entrance Gate',
      address: 'Head office, ground-floor entrance',
      kind: 'circle',
      center: office,
      radiusMeters: 150,
    },
    {
      id: 'warehouse',
      name: 'Warehouse Yard',
      address: 'Loading bays A–D',
      kind: 'polygon',
      points: [
        offsetPoint(yard, 90, -110),
        offsetPoint(yard, 110, 95),
        offsetPoint(yard, -80, 120),
        offsetPoint(yard, -100, -90),
      ],
    },
  ];
}

export function demoProfile(office: GeoPoint): StaffProfile {
  return {
    id: 'u-0241',
    employeeId: DEMO_EMPLOYEE_ID,
    name: 'Sokha Kim',
    email: DEMO_EMAIL,
    phone: '+855 12 345 678',
    position: 'Network Engineer',
    department: 'Operations',
    joinedOn: '2023-03-06',
    shift: {
      start: '08:00',
      end: '17:00',
      graceMinutes: 10,
      breakStart: '12:00',
      breakMinutes: 60,
      workDays: [1, 2, 3, 4, 5],
    },
    allowedAreas: demoAreas(office),
    allowedModes: ['office', 'remote', 'field'],
    leaveBalances: [
      { type: 'annual', totalDays: 18, usedDays: 6 },
      { type: 'sick', totalDays: 7, usedDays: 1 },
    ],
  };
}

/** The first working day at least `minBack` days before `today`. */
function workdayBack(profile: StaffProfile, today: Date, minBack: number): string {
  let d = addDays(startOfDay(today), -minBack);
  while (!profile.shift.workDays.includes(d.getDay())) d = addDays(d, -1);
  return toDateKey(d);
}
/** The seeded absence and the seeded day of approved leave. */
const absentDay = (p: StaffProfile, today: Date) => workdayBack(p, today, 8);
const leaveDay = (p: StaffProfile, today: Date) => workdayBack(p, today, 12);

/**
 * Six weeks of plausible history before `today`: mostly on time, a couple of
 * late arrivals, one absence, one day of leave, the odd evening of overtime.
 */
export function demoHistory(profile: StaffProfile, today: Date): AttendanceDay[] {
  const days: AttendanceDay[] = [];
  const office = profile.allowedAreas[0];
  const center = office.kind === 'circle' ? office.center : office.points[0];
  const absent = absentDay(profile, today);
  const leave = leaveDay(profile, today);
  for (let back = 45; back >= 1; back--) {
    const date = addDays(startOfDay(today), -back);
    if (!profile.shift.workDays.includes(date.getDay())) continue;
    if (toDateKey(date) === absent) continue;
    if (toDateKey(date) === leave) {
      days.push({ date: toDateKey(date), checkIn: null, checkOut: null, breaks: [], leave: 'annual' });
      continue;
    }
    const rand = mulberry32(Number(toDateKey(date).replace(/-/g, '')));
    const minutes = (base: string, spread: number, bias = 0) =>
      new Date(atTime(date, base).getTime() + (Math.round((rand() - 0.5) * spread) + bias) * 60_000);

    const checkIn = back === 6 || back === 27 ? minutes('08:00', 6, 22) : minutes('07:50', 24);
    const breakStart = minutes('12:05', 20);
    const breakEnd = new Date(breakStart.getTime() + (50 + Math.round(rand() * 15)) * 60_000);
    const checkOut = back % 5 === 2 ? minutes('18:10', 30) : minutes('17:05', 16);
    const punch = (at: Date): Punch => {
      const p = offsetPoint(center, (rand() - 0.5) * 60, (rand() - 0.5) * 60);
      return {
        at: at.toISOString(),
        location: { ...p, accuracy: 6 + Math.round(rand() * 12), mocked: false, timestamp: at.getTime() },
        mode: 'office',
        verification: 'biometric',
        areaId: office.id,
        areaName: office.name,
        distanceMeters: 10 + Math.round(rand() * 40),
      };
    };
    days.push({
      date: toDateKey(date),
      checkIn: punch(checkIn),
      checkOut: punch(checkOut),
      breaks: [{ start: breakStart.toISOString(), end: breakEnd.toISOString() }],
    });
  }
  return days;
}

export function demoLeaveRequests(profile: StaffProfile, today: Date): LeaveRequest[] {
  const day = leaveDay(profile, today);
  return [
    {
      id: 'lr-1',
      type: 'annual',
      from: day,
      to: day,
      days: 1,
      reason: 'Family event',
      status: 'approved',
      createdAt: addDays(startOfDay(today), -30).toISOString(),
    },
  ];
}
