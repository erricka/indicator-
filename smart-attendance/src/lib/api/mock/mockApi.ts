import {
  ApiError,
  type AllowedArea,
  type AttendanceApi,
  type AttendanceDay,
  type GeoPoint,
  type LocationFix,
  type Session,
  type StaffProfile,
} from '@/lib/api/types';
import { dayPhase } from '@/lib/attendance/rules';
import { validateLocation } from '@/lib/geo/geofence';
import { toDateKey } from '@/lib/time';

import { DEMO_EMAIL, DEMO_PASSWORD, demoHistory, demoProfile } from './seed';

export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type Db = {
  version: 1;
  users: Record<string, { email: string; password: string; profile: StaffProfile }>;
  /** token → user id */
  sessions: Record<string, string>;
  /** user id → date key → day */
  days: Record<string, Record<string, AttendanceDay>>;
};

export type MockApiOptions = {
  storage: KeyValueStorage;
  office: GeoPoint;
  maxAccuracyMeters: number;
  /** Simulated network latency in ms (0 in tests). */
  latencyMs?: number;
  now?: () => Date;
  /** Fixes older than this are refused, so a cached position can't be replayed. */
  maxFixAgeMs?: number;
};

const DB_KEY = 'smart-attendance/demo-db/v1';

const randomToken = () =>
  `demo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

/**
 * A complete attendance backend that runs on the device and persists to
 * AsyncStorage. It enforces the same rules a production server must enforce
 * (auth, geofence, accuracy, mock-location and state checks), so the app's
 * error handling is exercised for real.
 */
export function createMockApi(options: MockApiOptions): AttendanceApi {
  const { storage, office, maxAccuracyMeters, latencyMs = 0, maxFixAgeMs = 2 * 60_000 } = options;
  const now = options.now ?? (() => new Date());
  let cache: Db | null = null;

  const delay = () =>
    latencyMs > 0 ? new Promise((r) => setTimeout(r, latencyMs * (0.6 + Math.random() * 0.8))) : Promise.resolve();

  async function load(): Promise<Db> {
    if (cache) return cache;
    const raw = await storage.getItem(DB_KEY);
    if (raw) {
      cache = JSON.parse(raw) as Db;
      return cache;
    }
    const profile = demoProfile(office);
    const history = demoHistory(profile, now());
    cache = {
      version: 1,
      users: { [profile.id]: { email: DEMO_EMAIL, password: DEMO_PASSWORD, profile } },
      sessions: {},
      days: { [profile.id]: Object.fromEntries(history.map((d) => [d.date, d])) },
    };
    await save();
    return cache;
  }

  async function save() {
    if (cache) await storage.setItem(DB_KEY, JSON.stringify(cache));
  }

  async function authed(token: string) {
    const db = await load();
    const userId = db.sessions[token];
    const user = userId ? db.users[userId] : undefined;
    if (!user) throw new ApiError('UNAUTHORIZED', 'Your session has expired. Please sign in again.', 401);
    return { db, user };
  }

  function todayFor(db: Db, userId: string): AttendanceDay {
    const key = toDateKey(now());
    const days = (db.days[userId] ??= {});
    return (days[key] ??= { date: key, checkIn: null, checkOut: null, breaks: [] });
  }

  /** Server-side location check: never trust the client's own verdict. */
  function verifyLocation(fix: LocationFix, areas: AllowedArea[]) {
    if (Math.abs(now().getTime() - fix.timestamp) > maxFixAgeMs) {
      throw new ApiError('STALE_LOCATION', 'That location reading is too old. Refresh your position and try again.', 422);
    }
    const result = validateLocation(fix, areas, { maxAccuracyMeters });
    switch (result.status) {
      case 'inside':
        return result.best!;
      case 'no_areas':
        throw new ApiError('NO_ALLOWED_AREA', 'No work location is assigned to you. Contact HR.', 422);
      case 'mocked':
        throw new ApiError('MOCK_LOCATION', 'A simulated location was detected. Turn off mock-location apps.', 422);
      case 'low_accuracy':
        throw new ApiError('LOW_ACCURACY', 'GPS accuracy is too low. Move to an open area and try again.', 422);
      case 'outside':
        throw new ApiError('OUTSIDE_AREA', `You are outside ${result.best?.area.name ?? 'the allowed area'}.`, 422);
    }
  }

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  return {
    kind: 'mock',

    async signIn(email, password): Promise<Session> {
      await delay();
      const db = await load();
      const user = Object.values(db.users).find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      if (!user || user.password !== password) {
        throw new ApiError('INVALID_CREDENTIALS', 'Email or password is incorrect.', 401);
      }
      const token = randomToken();
      db.sessions[token] = user.profile.id;
      await save();
      return { token, user: clone(user.profile) };
    },

    async signOut(token) {
      const db = await load();
      delete db.sessions[token];
      await save();
    },

    async getProfile(token) {
      await delay();
      const { user } = await authed(token);
      return clone(user.profile);
    },

    async listDays(token, from, to) {
      await delay();
      const { db, user } = await authed(token);
      const days = Object.values(db.days[user.profile.id] ?? {})
        .filter((d) => d.date >= from && d.date <= to)
        .sort((a, b) => a.date.localeCompare(b.date));
      return clone(days);
    },

    async checkIn(token, fix) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      if (day.checkOut) throw new ApiError('ALREADY_CHECKED_OUT', 'You have already finished for today.', 409);
      if (day.checkIn) throw new ApiError('ALREADY_CHECKED_IN', 'You are already checked in.', 409);
      const area = verifyLocation(fix, user.profile.allowedAreas);
      day.checkIn = {
        at: now().toISOString(),
        location: fix,
        areaId: area.area.id,
        areaName: area.area.name,
        distanceMeters: Math.round(area.distanceToCenter),
      };
      await save();
      return clone(day);
    },

    async checkOut(token, fix) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      if (!day.checkIn) throw new ApiError('NOT_CHECKED_IN', 'Check in before checking out.', 409);
      if (day.checkOut) throw new ApiError('ALREADY_CHECKED_OUT', 'You have already checked out.', 409);
      const area = verifyLocation(fix, user.profile.allowedAreas);
      const at = now().toISOString();
      const open = day.breaks[day.breaks.length - 1];
      if (open && open.end == null) open.end = at; // checking out ends an open break
      day.checkOut = {
        at,
        location: fix,
        areaId: area.area.id,
        areaName: area.area.name,
        distanceMeters: Math.round(area.distanceToCenter),
      };
      await save();
      return clone(day);
    },

    async startBreak(token) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      const phase = dayPhase(day);
      if (phase === 'not_started') throw new ApiError('NOT_CHECKED_IN', 'Check in before starting a break.', 409);
      if (phase === 'finished') throw new ApiError('ALREADY_CHECKED_OUT', 'You have already checked out.', 409);
      if (phase === 'on_break') throw new ApiError('ON_BREAK', 'You are already on a break.', 409);
      day.breaks.push({ start: now().toISOString(), end: null });
      await save();
      return clone(day);
    },

    async endBreak(token) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      const open = day.breaks[day.breaks.length - 1];
      if (!open || open.end != null) throw new ApiError('NOT_ON_BREAK', 'You are not on a break.', 409);
      open.end = now().toISOString();
      await save();
      return clone(day);
    },

    async moveAreaTo(token, areaId, point) {
      await delay();
      const { user } = await authed(token);
      user.profile.allowedAreas = user.profile.allowedAreas.map((area): AllowedArea => {
        if (area.id !== areaId) return area;
        if (area.kind === 'circle') return { ...area, center: point };
        const n = area.points.length;
        const c = {
          latitude: area.points.reduce((s, p) => s + p.latitude, 0) / n,
          longitude: area.points.reduce((s, p) => s + p.longitude, 0) / n,
        };
        return {
          ...area,
          points: area.points.map((p) => ({
            latitude: p.latitude - c.latitude + point.latitude,
            longitude: p.longitude - c.longitude + point.longitude,
          })),
        };
      });
      await save();
      return clone(user.profile);
    },
  };
}
