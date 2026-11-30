/**
 * Shared domain types. These mirror the JSON contract the HTTP backend must
 * implement (see README → "Backend API contract").
 */

export type GeoPoint = {
  latitude: number;
  longitude: number;
};

/** A round geofence: a centre point and a radius in metres. */
export type CircleArea = {
  id: string;
  name: string;
  address?: string;
  kind: 'circle';
  center: GeoPoint;
  radiusMeters: number;
};

/** A polygon geofence, for sites that are not round (campus, warehouse yard). */
export type PolygonArea = {
  id: string;
  name: string;
  address?: string;
  kind: 'polygon';
  /** Vertices in order; the polygon is closed automatically. */
  points: GeoPoint[];
};

export type AllowedArea = CircleArea | PolygonArea;

export type WorkShift = {
  /** Shift start, local time `HH:mm`. */
  start: string;
  /** Shift end, local time `HH:mm`. */
  end: string;
  /** Minutes after `start` that still count as on time. */
  graceMinutes: number;
  /** Earliest time a break is expected to start, `HH:mm`. */
  breakStart: string;
  /** Unpaid break allowance, in minutes. */
  breakMinutes: number;
  /** Working days, 0 = Sunday … 6 = Saturday. */
  workDays: number[];
};

export type StaffProfile = {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  phone?: string;
  position: string;
  department: string;
  avatarUrl?: string;
  /** `YYYY-MM-DD` */
  joinedOn: string;
  shift: WorkShift;
  allowedAreas: AllowedArea[];
};

/** A GPS reading as sent to the backend with every check-in / check-out. */
export type LocationFix = GeoPoint & {
  /** Horizontal accuracy radius in metres, or null when the device did not report one. */
  accuracy: number | null;
  /** True when the OS reports the position as coming from a mock/simulated provider. */
  mocked: boolean;
  /** Epoch milliseconds when the fix was taken. */
  timestamp: number;
};

export type Punch = {
  /** ISO-8601 timestamp of the punch (server time). */
  at: string;
  location: LocationFix;
  areaId: string;
  areaName: string;
  /** Distance from the staff member to the area centre, in metres. */
  distanceMeters: number;
};

export type BreakPeriod = {
  start: string;
  end: string | null;
};

export type AttendanceDay = {
  /** Local calendar date `YYYY-MM-DD`. */
  date: string;
  checkIn: Punch | null;
  checkOut: Punch | null;
  breaks: BreakPeriod[];
};

export type Session = {
  token: string;
  user: StaffProfile;
};

export type ApiErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHORIZED'
  | 'OUTSIDE_AREA'
  | 'LOW_ACCURACY'
  | 'MOCK_LOCATION'
  | 'STALE_LOCATION'
  | 'NO_ALLOWED_AREA'
  | 'ALREADY_CHECKED_IN'
  | 'NOT_CHECKED_IN'
  | 'ALREADY_CHECKED_OUT'
  | 'ON_BREAK'
  | 'NOT_ON_BREAK'
  | 'NETWORK'
  | 'UNKNOWN';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;

  constructor(code: ApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Everything the app needs from a backend. Two implementations ship:
 * `createMockApi` (on-device demo backend) and `createHttpApi` (REST).
 */
export interface AttendanceApi {
  readonly kind: 'mock' | 'http';
  signIn(email: string, password: string): Promise<Session>;
  signOut(token: string): Promise<void>;
  getProfile(token: string): Promise<StaffProfile>;
  /** Days in the inclusive range, oldest first. Days without records may be omitted. */
  listDays(token: string, from: string, to: string): Promise<AttendanceDay[]>;
  checkIn(token: string, fix: LocationFix): Promise<AttendanceDay>;
  checkOut(token: string, fix: LocationFix): Promise<AttendanceDay>;
  startBreak(token: string): Promise<AttendanceDay>;
  endBreak(token: string): Promise<AttendanceDay>;
  /** Demo backend only: move an allowed area so the demo can be tried anywhere. */
  moveAreaTo?(token: string, areaId: string, point: GeoPoint): Promise<StaffProfile>;
}
