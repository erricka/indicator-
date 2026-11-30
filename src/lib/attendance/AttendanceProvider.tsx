import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  api,
  ApiError,
  type AttendanceDay,
  type GeoPoint,
  type LeaveRequest,
  type NewLeaveRequest,
  type PunchRequest,
} from '@/lib/api';
import { useSession } from '@/lib/auth/AuthProvider';
import { addDays, fromDateKey, toDateKey } from '@/lib/time';

type AttendanceContextValue = {
  todayKey: string;
  today: AttendanceDay | null;
  /** Every day fetched so far, keyed by `YYYY-MM-DD`. */
  days: Map<string, AttendanceDay>;
  loading: boolean;
  error: string | null;
  refresh(): Promise<void>;
  /** Fetches any days in the range that have not been loaded yet. */
  ensureRange(from: string, to: string): Promise<void>;
  checkIn(request: PunchRequest): Promise<AttendanceDay>;
  checkOut(request: PunchRequest): Promise<AttendanceDay>;
  startBreak(): Promise<AttendanceDay>;
  endBreak(): Promise<AttendanceDay>;
  leaveRequests: LeaveRequest[];
  requestLeave(request: NewLeaveRequest): Promise<LeaveRequest>;
  /** Demo backend only. */
  moveAreaTo?: (areaId: string, point: GeoPoint) => Promise<void>;
};

const AttendanceContext = createContext<AttendanceContextValue | null>(null);

/** Days loaded on start: enough for this month's stats and the recent-activity list. */
const INITIAL_DAYS = 45;

export function AttendanceProvider({ children }: { children: ReactNode }) {
  const { token, handleAuthError, setUser } = useSession();
  const [days, setDays] = useState<Map<string, AttendanceDay>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [todayKey, setTodayKey] = useState(() => toDateKey(new Date()));
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const loaded = useRef(new Set<string>());

  const merge = useCallback((incoming: AttendanceDay[], from: string, to: string) => {
    for (let d = fromDateKey(from); toDateKey(d) <= to; d = addDays(d, 1)) loaded.current.add(toDateKey(d));
    setDays((prev) => {
      const next = new Map(prev);
      for (const day of incoming) next.set(day.date, day);
      return next;
    });
  }, []);

  const fetchRange = useCallback(
    async (from: string, to: string) => {
      try {
        const result = await api.listDays(token, from, to);
        merge(result, from, to);
        setError(null);
      } catch (e) {
        if (!handleAuthError(e)) setError(e instanceof Error ? e.message : 'Could not load attendance.');
        throw e;
      }
    },
    [token, merge, handleAuthError],
  );

  /** Reloads recent history and rolls `todayKey` over after midnight. */
  const refresh = useCallback(async () => {
    const now = new Date();
    const key = toDateKey(now);
    await fetchRange(toDateKey(addDays(now, -INITIAL_DAYS)), key).catch(() => undefined);
    setTodayKey(key);
    setLoading(false);
  }, [fetchRange]);

  // Initial load; state is only set once the request settles.
  useEffect(() => {
    const now = new Date();
    const from = toDateKey(addDays(now, -INITIAL_DAYS));
    const to = toDateKey(now);
    api
      .listDays(token, from, to)
      .then((result) => merge(result, from, to))
      .catch((e) => {
        if (!handleAuthError(e)) setError(e instanceof Error ? e.message : 'Could not load attendance.');
      })
      .finally(() => setLoading(false));
    api
      .listLeaveRequests(token)
      .then(setLeaveRequests)
      .catch((e) => handleAuthError(e));
  }, [token, merge, handleAuthError]);

  const ensureRange = useCallback(
    async (from: string, to: string) => {
      const missing: string[] = [];
      for (let d = fromDateKey(from); toDateKey(d) <= to; d = addDays(d, 1)) {
        if (!loaded.current.has(toDateKey(d))) missing.push(toDateKey(d));
      }
      if (missing.length > 0) await fetchRange(missing[0], missing[missing.length - 1]).catch(() => undefined);
    },
    [fetchRange],
  );

  const run = useCallback(
    async (action: () => Promise<AttendanceDay>) => {
      try {
        const day = await action();
        setDays((prev) => new Map(prev).set(day.date, day));
        setTodayKey(day.date);
        return day;
      } catch (e) {
        handleAuthError(e);
        throw e;
      }
    },
    [handleAuthError],
  );

  const checkIn = useCallback((req: PunchRequest) => run(() => api.checkIn(token, req)), [run, token]);
  const checkOut = useCallback((req: PunchRequest) => run(() => api.checkOut(token, req)), [run, token]);

  const requestLeave = useCallback(
    async (req: NewLeaveRequest) => {
      try {
        const created = await api.requestLeave(token, req);
        setLeaveRequests((prev) => [created, ...prev]);
        return created;
      } catch (e) {
        handleAuthError(e);
        throw e;
      }
    },
    [token, handleAuthError],
  );
  const startBreak = useCallback(() => run(() => api.startBreak(token)), [run, token]);
  const endBreak = useCallback(() => run(() => api.endBreak(token)), [run, token]);

  const moveAreaTo = useMemo(() => {
    const move = api.moveAreaTo;
    if (!move) return undefined;
    return async (areaId: string, point: GeoPoint) => {
      try {
        setUser(await move(token, areaId, point));
      } catch (e) {
        if (!handleAuthError(e)) throw e;
      }
    };
  }, [token, setUser, handleAuthError]);

  const value = useMemo<AttendanceContextValue>(
    () => ({
      todayKey,
      today: days.get(todayKey) ?? null,
      days,
      loading,
      error,
      refresh,
      ensureRange,
      checkIn,
      checkOut,
      startBreak,
      endBreak,
      leaveRequests,
      requestLeave,
      moveAreaTo,
    }),
    [
      todayKey,
      days,
      loading,
      error,
      refresh,
      ensureRange,
      checkIn,
      checkOut,
      startBreak,
      endBreak,
      leaveRequests,
      requestLeave,
      moveAreaTo,
    ],
  );

  return <AttendanceContext value={value}>{children}</AttendanceContext>;
}

export function useAttendance(): AttendanceContextValue {
  const ctx = use(AttendanceContext);
  if (!ctx) throw new Error('useAttendance must be used inside <AttendanceProvider>');
  return ctx;
}

/** Human-readable message for any error thrown by an attendance action. */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}
