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

/** Where the staff member is working from. Only `office` is tied to an allowed area. */
export type WorkMode = 'office' | 'remote' | 'field';

export type LeaveType = 'annual' | 'sick' | 'unpaid';

export type LeaveBalance = {
  type: LeaveType;
  totalDays: number;
  usedDays: number;
};

export type LeaveRequest = {
  id: string;
  type: LeaveType;
  /** First and last day, `YYYY-MM-DD`, inclusive. */
  from: string;
  to: string;
  /** Working days the request covers. */
  days: number;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
};

export type NewLeaveRequest = Pick<LeaveRequest, 'type' | 'from' | 'to' | 'reason'>;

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
  /** Work modes this person may check in with. */
  allowedModes: WorkMode[];
  leaveBalances: LeaveBalance[];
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

/** Body of a check-in / check-out request. */
export type PunchRequest = {
  location: LocationFix;
  mode: WorkMode;
  /** How the device confirmed who is punching. Client-reported; informative only. */
  verification: 'biometric' | 'none';
};

export type Punch = {
  /** ISO-8601 timestamp of the punch (server time). */
  at: string;
  location: LocationFix;
  mode: WorkMode;
  verification: 'biometric' | 'none';
  /** The allowed area for office punches; null for remote / field. */
  areaId: string | null;
  /** Area name, or "Remote" / "Field" label. */
  areaName: string;
  /** Distance to the area centre for office punches, in metres. */
  distanceMeters: number | null;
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
  /** Set when the day is covered by approved leave. */
  leave?: LeaveType | null;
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
  | 'MODE_NOT_ALLOWED'
  | 'INVALID_LEAVE'
  | 'INSUFFICIENT_LEAVE'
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
  /** `login` is an employee ID (e.g. KH-0241) or an email address. */
  signIn(login: string, password: string): Promise<Session>;
  signOut(token: string): Promise<void>;
  getProfile(token: string): Promise<StaffProfile>;
  /** Days in the inclusive range, oldest first. Days without records may be omitted. */
  listDays(token: string, from: string, to: string): Promise<AttendanceDay[]>;
  checkIn(token: string, request: PunchRequest): Promise<AttendanceDay>;
  checkOut(token: string, request: PunchRequest): Promise<AttendanceDay>;
  startBreak(token: string): Promise<AttendanceDay>;
  endBreak(token: string): Promise<AttendanceDay>;
  listLeaveRequests(token: string): Promise<LeaveRequest[]>;
  requestLeave(token: string, request: NewLeaveRequest): Promise<LeaveRequest>;
  /** Demo backend only: move an allowed area so the demo can be tried anywhere. */
  moveAreaTo?(token: string, areaId: string, point: GeoPoint): Promise<StaffProfile>;
}
