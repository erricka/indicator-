import { ApiError, type AttendanceApi, type LocationFix } from '@/lib/api/types';
import { createMockApi, type KeyValueStorage } from '@/lib/api/mock/mockApi';
import { DEMO_EMAIL, DEMO_PASSWORD, offsetPoint } from '@/lib/api/mock/seed';
import { toDateKey } from '@/lib/time';

const office = { latitude: 11.5564, longitude: 104.9282 };

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      data.set(k, v);
    },
  };
}

let clock = new Date(2026, 6, 22, 8, 55); // Wed
const setup = () => {
  clock = new Date(2026, 6, 22, 8, 55);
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
const expectCode = async (p: Promise<unknown>, code: string) => {
  await expect(p).rejects.toBeInstanceOf(ApiError);
  await expect(p).rejects.toMatchObject({ code });
};
const signIn = async (api: AttendanceApi) => (await api.signIn(DEMO_EMAIL, DEMO_PASSWORD)).token;

describe('mock backend: auth', () => {
  it('signs in with the demo account (case-insensitive email)', async () => {
    const { api } = setup();
    const session = await api.signIn('  Staff@Demo.app ', DEMO_PASSWORD);
    expect(session.token).toMatch(/^demo_/);
    expect(session.user.allowedAreas.length).toBeGreaterThan(0);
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

describe('mock backend: check-in rules', () => {
  it('checks in from inside the office area', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const day = await api.checkIn(token, fix(20, 10));
    expect(day.date).toBe(toDateKey(clock));
    expect(day.checkIn?.areaId).toBe('main-office');
    expect(day.checkIn?.distanceMeters).toBeCloseTo(22, -1);
  });

  it('refuses check-in outside every allowed area', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.checkIn(token, fix(0, 400)), 'OUTSIDE_AREA');
  });

  it('accepts the warehouse polygon too', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const day = await api.checkIn(token, fix(-120, 650));
    expect(day.checkIn?.areaId).toBe('warehouse');
  });

  it('refuses inaccurate, mocked and stale fixes', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await expectCode(api.checkIn(token, fix(0, 0, { accuracy: 120 })), 'LOW_ACCURACY');
    await expectCode(api.checkIn(token, fix(0, 0, { mocked: true })), 'MOCK_LOCATION');
    await expectCode(api.checkIn(token, fix(0, 0, { timestamp: clock.getTime() - 10 * 60_000 })), 'STALE_LOCATION');
  });

  it('refuses a second check-in', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await api.checkIn(token, fix());
    await expectCode(api.checkIn(token, fix()), 'ALREADY_CHECKED_IN');
  });
});

describe('mock backend: a full day', () => {
  it('runs check-in → break → check-out and enforces order', async () => {
    const { api } = setup();
    const token = await signIn(api);

    await expectCode(api.checkOut(token, fix()), 'NOT_CHECKED_IN');
    await expectCode(api.startBreak(token), 'NOT_CHECKED_IN');

    await api.checkIn(token, fix());
    await expectCode(api.endBreak(token), 'NOT_ON_BREAK');

    clock = new Date(2026, 6, 22, 12, 5);
    await api.startBreak(token);
    await expectCode(api.startBreak(token), 'ON_BREAK');
    clock = new Date(2026, 6, 22, 12, 50);
    const afterBreak = await api.endBreak(token);
    expect(afterBreak.breaks).toHaveLength(1);
    expect(afterBreak.breaks[0].end).not.toBeNull();

    clock = new Date(2026, 6, 22, 18, 3);
    await expectCode(api.checkOut(token, fix(0, 500)), 'OUTSIDE_AREA');
    const done = await api.checkOut(token, fix(5, 5));
    expect(done.checkOut).not.toBeNull();
    await expectCode(api.checkOut(token, fix()), 'ALREADY_CHECKED_OUT');
    await expectCode(api.checkIn(token, fix()), 'ALREADY_CHECKED_OUT');
  });

  it('closes an open break on check-out', async () => {
    const { api } = setup();
    const token = await signIn(api);
    await api.checkIn(token, fix());
    clock = new Date(2026, 6, 22, 17, 0);
    await api.startBreak(token);
    clock = new Date(2026, 6, 22, 17, 20);
    const day = await api.checkOut(token, fix());
    expect(day.breaks[0].end).toBe(day.checkOut?.at);
  });
});

describe('mock backend: history and demo tools', () => {
  it('seeds weekday history before today', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const days = await api.listDays(token, '2026-06-01', '2026-07-21');
    expect(days.length).toBeGreaterThan(10);
    for (const d of days) {
      const weekday = new Date(`${d.date}T12:00:00`).getDay();
      expect(weekday).toBeGreaterThanOrEqual(1);
      expect(weekday).toBeLessThanOrEqual(5);
      expect(d.checkIn && d.checkOut).toBeTruthy();
    }
    expect(days.map((d) => d.date)).toEqual([...days.map((d) => d.date)].sort());
  });

  it('moves the office so the demo works anywhere', async () => {
    const { api } = setup();
    const token = await signIn(api);
    const elsewhere = { latitude: 48.8584, longitude: 2.2945 };
    await api.moveAreaTo!(token, 'main-office', elsewhere);
    const day = await api.checkIn(token, { ...elsewhere, accuracy: 5, mocked: false, timestamp: clock.getTime() });
    expect(day.checkIn?.areaId).toBe('main-office');
  });
});
