import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { api, ApiError } from './client';
import type { Balance, CorrectionType, Day, LeaveType, MonthSummary, Notice, Paged, TeamMember, Timetable, Today } from './types';

export const keys = {
  today: ['today'] as const,
  history: (month: string) => ['history', month] as const,
  notifications: ['notifications'] as const,
  balances: ['balances'] as const,
};

export const useToday = () => useQuery({ queryKey: keys.today, queryFn: () => api<{ data: Today }>('/attendance/today').then((r) => r.data), refetchInterval: 60_000 });
export const useHistory = (month: string) =>
  useQuery({ queryKey: keys.history(month), queryFn: () => api<{ data: Day[]; summary: MonthSummary }>('/attendance/history', { query: { month } }) });
export const useNotifications = () =>
  useQuery({ queryKey: keys.notifications, queryFn: () => api<{ data: Notice[]; unread: number }>('/notifications'), refetchInterval: 90_000 });
export const useBalances = () => useQuery({ queryKey: keys.balances, queryFn: () => api<{ data: Balance[] }>('/leave/balances').then((r) => r.data) });
export const useLeaveTypes = () => useQuery({ queryKey: ['leave-types'], queryFn: () => api<{ data: LeaveType[] }>('/leave/types').then((r) => r.data.filter((t) => t.active)) });
export const useCorrectionTypes = () =>
  useQuery({ queryKey: ['correction-types'], queryFn: () => api<{ data: CorrectionType[] }>('/corrections/types').then((r) => r.data.filter((t) => t.active)) });
export const useTimetables = () => useQuery({ queryKey: ['timetables'], queryFn: () => api<{ data: Timetable[] }>('/timetables').then((r) => r.data) });
export const useApprover = () => useQuery({ queryKey: ['approver'], queryFn: () => api<{ data: { id: number; name: string; position: string | null } | null }>('/leave/approver').then((r) => r.data) });
export const useTeam = (enabled: boolean) =>
  useQuery({ queryKey: ['team'], enabled, queryFn: () => api<{ data: TeamMember[]; pending: { leave: number; corrections: number; overtime: number } }>('/team') });

export function useRequests<T>(path: string, scope: 'mine' | 'approvals', status?: string) {
  return useQuery({ queryKey: [path, scope, status ?? ''], queryFn: () => api<Paged<T>>(path, { query: { scope, status, per_page: 50 } }) });
}

/** A mutation that refreshes the given queries afterwards. */
export function useAction<V, R = unknown>(fn: (v: V) => Promise<R>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })) });
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e ? 'Something went wrong. Please try again.' : null);
