import { ApiError, type AttendanceApi, type LocationFix, type PunchRequest, type WorkMode } from '@/lib/api/types';
import { createMockApi, type KeyValueStorage } from '@/lib/api/mock/mockApi';
import { DEMO_EMAIL, DEMO_EMPLOYEE_ID, DEMO_PASSWORD, offsetPoint } from '@/lib/api/mock/seed';
import { toDateKey } from '@/lib/time';

const office = { latitude: 11.5564, longitude: 104.9282 };

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      data.set(k, v);
    },
  };
}

let clock = new Date(2026, 10, 25, 7, 55); // Wed 25 Nov 2026
const setup = () => {
  clock = new Date(2026, 10, 25, 7, 55);
  const storage = memoryStorage();
  const api = createMockApi({ storage, office, maxAccuracyMeters: 50, now: () => clock });
  return { api, storage };
};
const fix = (northM = 0, eastM = 0, extra: Partial<LocationFix> = {}): LocationFix => ({
  ...offsetPoint(office, northM, eastM),
  accuracy: 8,
  mocked: false,
  timestamp: clock.getTime(),
  ...extra,
});
/** A punch request from `northM`/`eastM` metres off the office centre. */
const at = (northM = 0, eastM = 0, extra: Partial<LocationFix> = {}, mode: WorkMode = 'office'): PunchRequest => ({
  location: fix(northM, eastM, extra),
  mode,
  verification: 'biometric',
});
const expectCode = async (p: Promise<unknown>, code: string) => {
  await expect(p).rejects.toBeInstanceOf(ApiError);
  await expect(p).rejects.toMatchObject({ code });
};
const signIn = async (api: AttendanceApi) => (await api.signIn(DEMO_EMPLOYEE_ID, DEMO_PASSWORD)).token;

describe('mock backend: auth', () => {
  it('signs in with the employee ID or the email, case-insensitively', async () => {
    const { api } = setup();
    const byId = await api.signIn(' kh-0241 ', DEMO_PASSWORD);
    expect(byId.token).toMatch(/^demo_/);
    expect(byId.user.employeeId).toBe(DEMO_EMPLOYEE_ID);
    const byEmail = await api.signIn('Staff@Demo.app', DEMO_PASSWORD);
    expect(byEmail.user.id).toBe(byId.user.id);
  });

  it('rejects a wrong password', async () => {
    const { api } = setup();
    await expectCode(api.signIn(DEMO_EMAIL, 'nope'), 'INVALID_CREDENTIALS');
  });

  it('rejects unknown and revoked tokens', async () => {
    const { api } = setup();
    await expectCode(api.getProfile('bogus'), 'UNAUTHORIZED');
    const token = await signIn(api);
    await api.signOut(token);
    await expectCode(api.getProfile(token), 'UNAUTHORIZED');
  });

  it('persists across instances', async () => {
    const { api, storage } = setup();
    const token = await signIn(api);
    const again = createMockApi({ storage, office, maxAccuracyMeters: 50, now: () => clock });
    await expect(again.getProfile(token)).resolves.toMatchObject({ email: DEMO_EMAIL });
  });
});

describe('mock backend: office check-in rules', () => {
  it('checks in from inside the office area and records mode and verification', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const day = await api.checkIn(token, at(20, 10));
    expect(day.date).toBe(toDateKey(clock));
    expect(day.checkIn).toMatchObject({ areaId: 'main-office', mode: 'office', verification: 'biometric' });
    expect(day.checkIn?.distanceMeters).toBeCloseTo(22, -1);
  });

  it('refuses check-in outside every allowed area', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.checkIn(token, at(0, 400)), 'OUTSIDE_AREA');
  });

  it('accepts the warehouse polygon too', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const day = await api.checkIn(token, at(-120, 650));
    expect(day.checkIn?.areaId).toBe('warehouse');
  });

  it('refuses inaccurate, mocked and stale fixes', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.checkIn(token, at(0, 0, { accuracy: 120 })), 'LOW_ACCURACY');
    await expectCode(api.checkIn(token, at(0, 0, { mocked: true })), 'MOCK_LOCATION');
    await expectCode(api.checkIn(token, at(0, 0, { timestamp: clock.getTime() - 10 * 60_000 })), 'STALE_LOCATION');
  });

  it('refuses a second check-in', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await api.checkIn(token, at());
    await expectCode(api.checkIn(token, at()), 'ALREADY_CHECKED_IN');
  });
});

describe('mock backend: remote and field work', () => {
  it('accepts a remote check-in far from any office, without an area', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const day = await api.checkIn(token, at(0, 8000, {}, 'remote'));
    expect(day.checkIn).toMatchObject({ mode: 'remote', areaId: null, areaName: 'Remote', distanceMeters: null });
  });

  it('still requires a genuine, accurate fix for field work', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.checkIn(token, at(0, 8000, { mocked: true }, 'field')), 'MOCK_LOCATION');
    await expectCode(api.checkIn(token, at(0, 8000, { accuracy: 200 }, 'field')), 'LOW_ACCURACY');
    const day = await api.checkIn(token, at(0, 8000, {}, 'field'));
    expect(day.checkIn?.areaName).toBe('Field work');
  });

  it('refuses modes the staff member is not set up for', async () => {
    const { api, storage } = setup();
    const token = await signIn(api);
    // Edit the stored profile directly, as an admin would on the server.
    const key = 'smart-attendance/demo-db/v2';
    const db = JSON.parse((await storage.getItem(key))!);
    db.users['u-0241'].profile.allowedModes = ['office'];
    await storage.setItem(key, JSON.stringify(db));
    const fresh = createMockApi({ storage, office, maxAccuracyMeters: 50, now: () => clock });
    await expectCode(fresh.checkIn(token, at(0, 0, {}, 'remote')), 'MODE_NOT_ALLOWED');
  });
});

describe('mock backend: a full day', () => {
  it('runs check-in → break → check-out and enforces order', async () => {
    const { api } = setup();
    const token = await signIn(api);

    await expectCode(api.checkOut(token, at()), 'NOT_CHECKED_IN');
    await expectCode(api.startBreak(token), 'NOT_CHECKED_IN');

    await api.checkIn(token, at());
    await expectCode(api.endBreak(token), 'NOT_ON_BREAK');

    clock = new Date(2026, 10, 25, 12, 5);
    await api.startBreak(token);
    await expectCode(api.startBreak(token), 'ON_BREAK');
    clock = new Date(2026, 10, 25, 12, 50);
    const afterBreak = await api.endBreak(token);
    expect(afterBreak.breaks).toHaveLength(1);
    expect(afterBreak.breaks[0].end).not.toBeNull();

    clock = new Date(2026, 10, 25, 17, 6);
    await expectCode(api.checkOut(token, at(0, 500)), 'OUTSIDE_AREA');
    const done = await api.checkOut(token, at(5, 5));
    expect(done.checkOut).not.toBeNull();
    await expectCode(api.checkOut(token, at()), 'ALREADY_CHECKED_OUT');
    await expectCode(api.checkIn(token, at()), 'ALREADY_CHECKED_OUT');
  });

  it('closes an open break on check-out', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await api.checkIn(token, at());
    clock = new Date(2026, 10, 25, 16, 0);
    await api.startBreak(token);
    clock = new Date(2026, 10, 25, 16, 20);
    const day = await api.checkOut(token, at());
    expect(day.breaks[0].end).toBe(day.checkOut?.at);
  });
});

describe('mock backend: leave', () => {
  it('seeds a balance and an approved leave day in the history', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const profile = await api.getProfile(token);
    expect(profile.leaveBalances.find((b) => b.type === 'annual')).toMatchObject({ totalDays: 18, usedDays: 6 });
    const requests = await api.listLeaveRequests(token);
    expect(requests[0]).toMatchObject({ status: 'approved', days: 1 });
    const days = await api.listDays(token, requests[0].from, requests[0].to);
    expect(days[0].leave).toBe('annual');
  });

  it('creates a pending request counting only working days', async () => {
    const { api } = setup();
    const token = await signIn(api);
    // Fri 27 → Mon 30 Nov: Sat/Sun are not working days.
    const req = await api.requestLeave(token, { type: 'annual', from: '2026-11-27', to: '2026-11-30', reason: ' Trip ' });
    expect(req).toMatchObject({ status: 'pending', days: 2, reason: 'Trip' });
    expect((await api.listLeaveRequests(token))[0].id).toBe(req.id);
  });

  it('rejects invalid, past, weekend-only, overlapping and over-balance requests', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.requestLeave(token, { type: 'annual', from: '2026-11-30', to: '2026-11-27' }), 'INVALID_LEAVE');
    await expectCode(api.requestLeave(token, { type: 'annual', from: '2026-11-20', to: '2026-11-20' }), 'INVALID_LEAVE');
    await expectCode(api.requestLeave(token, { type: 'annual', from: '2026-11-28', to: '2026-11-29' }), 'INVALID_LEAVE');
    await api.requestLeave(token, { type: 'sick', from: '2026-11-26', to: '2026-11-26' });
    await expectCode(api.requestLeave(token, { type: 'annual', from: '2026-11-26', to: '2026-11-27' }), 'INVALID_LEAVE');
    // 6 sick days left after the pending one; 7 working days is too many.
    await expectCode(api.requestLeave(token, { type: 'sick', from: '2026-12-01', to: '2026-12-09' }), 'INSUFFICIENT_LEAVE');
    // Unpaid leave has no balance.
    await expect(api.requestLeave(token, { type: 'unpaid', from: '2026-12-01', to: '2026-12-09' })).resolves.toMatchObject({ days: 7 });
  });
});

describe('mock backend: history and demo tools', () => {
  it('seeds weekday history before today', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const days = await api.listDays(token, '2026-10-01', '2026-11-24');
    expect(days.length).toBeGreaterThan(10);
    for (const d of days) {
      const weekday = new Date(`${d.date}T12:00:00`).getDay();
      expect(weekday).toBeGreaterThanOrEqual(1);
      expect(weekday).toBeLessThanOrEqual(5);
      expect(Boolean(d.checkIn && d.checkOut) || d.leave === 'annual').toBe(true);
    }
    expect(days.map((d) => d.date)).toEqual([...days.map((d) => d.date)].sort());
  });

  it('moves the office so the demo works anywhere', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const elsewhere = { latitude: 48.8584, longitude: 2.2945 };
    await api.moveAreaTo!(token, 'main-office', elsewhere);
    const day = await api.checkIn(token, {
      location: { ...elsewhere, accuracy: 5, mocked: false, timestamp: clock.getTime() },
      mode: 'office',
      verification: 'none',
    });
    expect(day.checkIn?.areaId).toBe('main-office');
  });
});

describe('mock backend: seeded history lands on working days', () => {
  it.each([
    new Date(2026, 10, 30, 7, 40), // a Monday, when fixed offsets would hit weekends
    new Date(2026, 10, 25, 7, 55), // a Wednesday
  ])('has one absence and one leave day before %s', async (when) => {
    const storage = memoryStorage();
    const api = createMockApi({ storage, office, maxAccuracyMeters: 50, now: () => when });
    const token = (await api.signIn(DEMO_EMPLOYEE_ID, DEMO_PASSWORD)).token;
    const days = await api.listDays(token, '2026-10-01', toDateKey(when));
    const leave = days.filter((d) => d.leave);
    expect(leave).toHaveLength(1);
    expect([1, 2, 3, 4, 5]).toContain(new Date(`${leave[0].date}T12:00:00`).getDay());
    const recorded = new Set(days.map((d) => d.date));
    const missingWorkdays: string[] = [];
    for (let d = new Date(when.getTime() - 20 * 86_400_000); toDateKey(d) < toDateKey(when); d = new Date(d.getTime() + 86_400_000)) {
      if (d.getDay() >= 1 && d.getDay() <= 5 && !recorded.has(toDateKey(d))) missingWorkdays.push(toDateKey(d));
    }
    expect(missingWorkdays).toHaveLength(1); // the one absence
  });
});
