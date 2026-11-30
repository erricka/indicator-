import {
  ApiError,
  type AllowedArea,
  type AttendanceApi,
  type AttendanceDay,
  type GeoPoint,
  type LeaveRequest,
  type Punch,
  type PunchRequest,
  type Session,
  type StaffProfile,
} from '@/lib/api/types';
import { dayPhase } from '@/lib/attendance/rules';
import { validatePunchLocation } from '@/lib/geo/geofence';
import { addDays, fromDateKey, toDateKey } from '@/lib/time';

import { DEMO_PASSWORD, demoHistory, demoLeaveRequests, demoProfile } from './seed';

export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type Db = {
  version: 2;
  users: Record<string, { password: string; profile: StaffProfile }>;
  /** token → user id */
  sessions: Record<string, string>;
  /** user id → date key → day */
  days: Record<string, Record<string, AttendanceDay>>;
  /** user id → leave requests */
  leave: Record<string, LeaveRequest[]>;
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

const DB_KEY = 'smart-attendance/demo-db/v2';
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const MODE_LABEL = { remote: 'Remote', field: 'Field work' } as const;

const randomToken = () =>
  `demo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

/**
 * A complete attendance backend that runs on the device and persists to
 * AsyncStorage. It enforces the rules a production server must enforce (auth,
 * work-mode permissions, geofence, GPS accuracy, mock-location, fix freshness,
 * punch order, leave balance), so the app's error handling is exercised for real.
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
      version: 2,
      users: { [profile.id]: { password: DEMO_PASSWORD, profile } },
      sessions: {},
      days: { [profile.id]: Object.fromEntries(history.map((d) => [d.date, d])) },
      leave: { [profile.id]: demoLeaveRequests(profile, now()) },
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
  function verifyPunch(req: PunchRequest, profile: StaffProfile): Punch {
    if (!profile.allowedModes.includes(req.mode)) {
      throw new ApiError('MODE_NOT_ALLOWED', `You are not set up for ${req.mode} check-ins. Contact HR.`, 403);
    }
    const fix = req.location;
    if (Math.abs(now().getTime() - fix.timestamp) > maxFixAgeMs) {
      throw new ApiError('STALE_LOCATION', 'That location reading is too old. Refresh your position and try again.', 422);
    }
    const result = validatePunchLocation(fix, profile.allowedAreas, req.mode, { maxAccuracyMeters });
    const base = { at: now().toISOString(), location: fix, mode: req.mode, verification: req.verification };
    switch (result.status) {
      case 'inside':
        return {
          ...base,
          areaId: result.best!.area.id,
          areaName: result.best!.area.name,
          distanceMeters: Math.round(result.best!.distanceToCenter),
        };
      case 'unrestricted':
        return { ...base, areaId: null, areaName: MODE_LABEL[req.mode as 'remote' | 'field'], distanceMeters: null };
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

  /** Working days (per the shift) in an inclusive date range. */
  function workingDaysIn(from: string, to: string, profile: StaffProfile): number {
    let n = 0;
    for (let d = fromDateKey(from); toDateKey(d) <= to; d = addDays(d, 1)) {
      if (profile.shift.workDays.includes(d.getDay())) n++;
    }
    return n;
  }

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  return {
    kind: 'mock',

    async signIn(login, password): Promise<Session> {
      await delay();
      const db = await load();
      const id = login.trim().toLowerCase();
      const user = Object.values(db.users).find(
        (u) => u.profile.email.toLowerCase() === id || u.profile.employeeId.toLowerCase() === id,
      );
      if (!user || user.password !== password) {
        throw new ApiError('INVALID_CREDENTIALS', 'Employee ID, email or password is incorrect.', 401);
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

    async checkIn(token, req) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      if (day.checkOut) throw new ApiError('ALREADY_CHECKED_OUT', 'You have already finished for today.', 409);
      if (day.checkIn) throw new ApiError('ALREADY_CHECKED_IN', 'You are already checked in.', 409);
      day.checkIn = verifyPunch(req, user.profile);
      await save();
      return clone(day);
    },

    async checkOut(token, req) {
      await delay();
      const { db, user } = await authed(token);
      const day = todayFor(db, user.profile.id);
      if (!day.checkIn) throw new ApiError('NOT_CHECKED_IN', 'Check in before checking out.', 409);
      if (day.checkOut) throw new ApiError('ALREADY_CHECKED_OUT', 'You have already checked out.', 409);
      const punch = verifyPunch(req, user.profile);
      const open = day.breaks[day.breaks.length - 1];
      if (open && open.end == null) open.end = punch.at; // checking out ends an open break
      day.checkOut = punch;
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

    async listLeaveRequests(token) {
      await delay();
      const { db, user } = await authed(token);
      return clone([...(db.leave[user.profile.id] ?? [])].sort((a, b) => b.from.localeCompare(a.from)));
    },

    async requestLeave(token, req) {
      await delay();
      const { db, user } = await authed(token);
      const profile = user.profile;
      const today = toDateKey(now());
      if (!DATE_KEY.test(req.from) || !DATE_KEY.test(req.to) || req.from > req.to) {
        throw new ApiError('INVALID_LEAVE', 'Choose a valid start and end date.', 422);
      }
      if (req.from < today) throw new ApiError('INVALID_LEAVE', 'Leave cannot start in the past.', 422);
      const days = workingDaysIn(req.from, req.to, profile);
      if (days === 0) throw new ApiError('INVALID_LEAVE', 'Those dates have no working days.', 422);
      const requests = (db.leave[profile.id] ??= []);
      const overlaps = requests.some((r) => r.status !== 'rejected' && r.from <= req.to && req.from <= r.to);
      if (overlaps) throw new ApiError('INVALID_LEAVE', 'You already have leave on some of those days.', 409);
      const balance = profile.leaveBalances.find((b) => b.type === req.type);
      if (balance) {
        const pending = requests
          .filter((r) => r.type === req.type && r.status === 'pending')
          .reduce((sum, r) => sum + r.days, 0);
        const left = balance.totalDays - balance.usedDays - pending;
        if (days > left) {
          throw new ApiError('INSUFFICIENT_LEAVE', `Only ${left} day${left === 1 ? '' : 's'} of this leave left.`, 422);
        }
      }
      const request: LeaveRequest = {
        id: `lr-${Date.now().toString(36)}`,
        type: req.type,
        from: req.from,
        to: req.to,
        days,
        reason: req.reason?.trim() || undefined,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      requests.push(request);
      await save();
      return clone(request);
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
