import {
  ApiError,
  type ApiErrorCode,
  type AttendanceApi,
  type AttendanceDay,
  type LeaveRequest,
  type Session,
  type StaffProfile,
} from './types';

const KNOWN_CODES: ApiErrorCode[] = [
  'INVALID_CREDENTIALS',
  'UNAUTHORIZED',
  'OUTSIDE_AREA',
  'LOW_ACCURACY',
  'MOCK_LOCATION',
  'STALE_LOCATION',
  'NO_ALLOWED_AREA',
  'ALREADY_CHECKED_IN',
  'NOT_CHECKED_IN',
  'ALREADY_CHECKED_OUT',
  'ON_BREAK',
  'NOT_ON_BREAK',
  'MODE_NOT_ALLOWED',
  'INVALID_LEAVE',
  'INSUFFICIENT_LEAVE',
];

/**
 * REST client for a real attendance backend. The contract is documented in
 * the README; errors are expected as `{ "code": "...", "message": "..." }`.
 */
export function createHttpApi(baseUrl: string, timeoutMs = 15_000): AttendanceApi {
  async function request<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : null),
          ...(token ? { Authorization: `Bearer ${token}` } : null),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError('NETWORK', 'Cannot reach the server. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // non-JSON body; handled below
    }

    if (!res.ok) {
      const err = (json ?? {}) as { code?: string; message?: string };
      const code: ApiErrorCode =
        res.status === 401 && !err.code
          ? 'UNAUTHORIZED'
          : KNOWN_CODES.includes(err.code as ApiErrorCode)
            ? (err.code as ApiErrorCode)
            : 'UNKNOWN';
      throw new ApiError(code, err.message ?? `Request failed (${res.status}).`, res.status);
    }
    return json as T;
  }

  return {
    kind: 'http',
    signIn: (login, password) => request<Session>('POST', '/auth/login', undefined, { login, password }),
    signOut: (token) => request<void>('POST', '/auth/logout', token).catch(() => undefined),
    getProfile: (token) => request<StaffProfile>('GET', '/me', token),
    listDays: (token, from, to) =>
      request<AttendanceDay[]>('GET', `/attendance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token),
    checkIn: (token, body) => request<AttendanceDay>('POST', '/attendance/check-in', token, body),
    checkOut: (token, body) => request<AttendanceDay>('POST', '/attendance/check-out', token, body),
    startBreak: (token) => request<AttendanceDay>('POST', '/attendance/break/start', token),
    endBreak: (token) => request<AttendanceDay>('POST', '/attendance/break/end', token),
    listLeaveRequests: (token) => request<LeaveRequest[]>('GET', '/leave/requests', token),
    requestLeave: (token, body) => request<LeaveRequest>('POST', '/leave/requests', token, body),
  };
}
