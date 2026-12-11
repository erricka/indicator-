import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { api, ApiError } from './client';
import type { Balance, Colleague, CorrectionType, Dashboard, JobPeriod, LeaveHistory, Day, Employee, GridRow, LeaveType, MonthSummary, Notice, Paged, TeamMember, Timetable, Today } from './types';

export const keys = {
  today: ['today'] as const,
  history: (month: string) => ['history', month] as const,
  notifications: ['notifications'] as const,
  balances: ['balances'] as const,
};

export const useToday = () => useQuery({ queryKey: keys.today, queryFn: () => api<{ data: Today }>('/attendance/today').then((r) => r.data), refetchOnWindowFocus: 'always' });
export const useHistory = (month: string) =>
  useQuery({ queryKey: keys.history(month), queryFn: () => api<{ data: Day[]; summary: MonthSummary }>('/attendance/history', { query: { month } }) });
export const useNotifications = () =>
  useQuery({ queryKey: keys.notifications, queryFn: () => api<{ data: Notice[]; unread: number }>('/notifications') });
export const useBalances = () => useQuery({ queryKey: keys.balances, queryFn: () => api<{ data: Balance[] }>('/leave/balances').then((r) => r.data) });
export const useLeaveHistory = (balanceId: number | null) =>
  useQuery({ queryKey: ['leave-history', balanceId], enabled: balanceId !== null, queryFn: () => api<{ data: LeaveHistory }>(`/leave/balances/${balanceId}/history`).then((r) => r.data) });
export const useLeaveTypes = () => useQuery({ queryKey: ['leave-types'], queryFn: () => api<{ data: LeaveType[] }>('/leave/types').then((r) => r.data.filter((t) => t.active)) });
export const useCorrectionTypes = () =>
  useQuery({ queryKey: ['correction-types'], queryFn: () => api<{ data: CorrectionType[] }>('/corrections/types').then((r) => r.data.filter((t) => t.active)) });
export const useTimetables = () => useQuery({ queryKey: ['timetables'], queryFn: () => api<{ data: Timetable[] }>('/timetables').then((r) => r.data) });
/** Who decides a new leave request: the head (`data`) and the company's route (head, head_then_hr or hr). */
export const useApprover = () =>
  useQuery({ queryKey: ['approver'], queryFn: () => api<{ data: { id: number; name: string; position: string | null } | null; route?: string }>('/leave/approver').then((r) => ({ head: r.data, route: r.route ?? 'head' })) });
export const useTeam = (enabled: boolean) =>
  useQuery({ queryKey: ['team'], enabled, queryFn: () => api<{ data: TeamMember[]; pending: { leave: number; corrections: number; overtime: number } }>('/team') });

// --- HR -------------------------------------------------------------------
/** Admins and supervisors: people they look after and today's attendance. */
export const HR_PERMISSIONS = ['staff.create', 'staff.manage', 'checkin.control', 'reports.department'] as const;

export const useDashboard = (date: string, enabled = true) =>
  useQuery({ queryKey: ['dashboard', date], enabled, queryFn: () => api<{ data: Dashboard }>('/dashboard', { query: { date } }).then((r) => r.data) });
export const useEmployees = (search: string, enabled = true, status: 'active' | 'inactive' = 'active') =>
  useQuery({ queryKey: ['employees', search, status], enabled, queryFn: () => api<{ data: Employee[]; meta: { total: number } }>('/employees', { query: { search: search || undefined, status, per_page: 200 } }) });
export const useEmployee = (id: number) => useQuery({ queryKey: ['employee', id], queryFn: () => api<{ data: Employee }>(`/employees/${id}`).then((r) => r.data) });
export const useJobHistory = (id: number) => useQuery({ queryKey: ['job-history', id], queryFn: () => api<{ data: JobPeriod[] }>(`/employees/${id}/history`).then((r) => r.data) });
export const usePersonDays = (userId: number, from: string, to: string) =>
  useQuery({ queryKey: ['grid', userId, from, to], queryFn: () => api<{ data: GridRow[] }>('/reports/grid', { query: { user_id: userId, from, to } }).then((r) => r.data[0]?.days ?? []) });
/** Requests waiting for this person's decision, across leave, missed punches and overtime. */
const pendingQuery = (path: string, enabled: boolean) => ({
  queryKey: [path, 'approvals', ''], enabled, queryFn: () => api<Paged<unknown>>(path, { query: { scope: 'approvals', per_page: 50 } }),
});
export function usePendingCount(enabled: boolean) {
  const leave = useQuery(pendingQuery('/leave/requests', enabled));
  const missed = useQuery(pendingQuery('/corrections', enabled));
  const overtime = useQuery(pendingQuery('/overtime', enabled));
  return [leave, missed, overtime].reduce((n, r) => n + (r.data?.data.length ?? 0), 0);
}

/** Colleagues who can cover while someone is on leave (own unit first). */
export const useSubstitutes = (enabled = true) =>
  useQuery({ queryKey: ['leave-substitutes'], enabled, staleTime: 5 * 60_000, queryFn: () => api<{ data: Colleague[] }>('/leave/substitutes').then((r) => r.data) });

export function useRequests<T>(path: string, scope: 'mine' | 'approvals' | 'cover', status?: string) {
  // Supervisor and HR share the approval list: refresh it often so a request
  // someone else already decided drops off.
  return useQuery({ queryKey: [path, scope, status ?? ''], queryFn: () => api<Paged<T>>(path, { query: { scope, status, per_page: 50 } }) });
}

/** A mutation that refreshes the given queries afterwards. */
export function useAction<V, R = unknown>(fn: (v: V) => Promise<R>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })) });
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e ? 'Something went wrong. Please try again.' : null);
