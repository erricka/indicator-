import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui';
import { api, ApiError } from './api';
import type { Department, Paged, Shift, Timetable, Location as Site } from './types';

export const useDepartments = () => useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Department[] }>('/departments').then((r) => r.data) });
export const useShifts = () => useQuery({ queryKey: ['shifts'], queryFn: () => api<{ data: Shift[] }>('/shifts').then((r) => r.data) });
export const useTimetables = () => useQuery({ queryKey: ['timetables'], queryFn: () => api<{ data: Timetable[] }>('/timetables').then((r) => r.data) });
export const useSites = (enabled = true) => useQuery({ queryKey: ['locations'], queryFn: () => api<{ data: Site[] }>('/locations').then((r) => r.data), enabled });

/** Pending approvals for the sidebar badges. */
export function usePendingCounts(enabled: boolean) {
  return useQuery({
    queryKey: ['pending-counts'],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const total = (path: string) => api<Paged<unknown>>(path, { query: { scope: 'approvals', per_page: 1 } }).then((r) => r.meta.total);
      const [leave, corrections, overtime] = await Promise.all([total('/leave/requests'), total('/corrections'), total('/overtime')]);
      return { leave, corrections, overtime };
    },
  });
}

/**
 * Mutation with toasts and cache invalidation in one place.
 */
export function useAction<TVars, TResult = unknown>(fn: (v: TVars) => Promise<TResult>, opts: { success?: string | ((r: TResult) => string); invalidate?: QueryKey[]; onSuccess?: (r: TResult) => void; onConflict?: () => void } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      const msg = typeof opts.success === 'function' ? opts.success(r) : opts.success;
      if (msg) toast('success', msg);
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      toast('error', e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      // 409: someone else changed it first (e.g. the supervisor already decided), so show the latest.
      if (e instanceof ApiError && e.status === 409) {
        opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
        opts.onConflict?.();
      }
    },
  });
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const set = (next: 'light' | 'dark') => {
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('khatt.theme', next);
    } catch {
      /* ignore */
    }
    setDark(next === 'dark');
  };
  return { dark, set };
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e ? 'Something went wrong.' : undefined);
export const fieldError = (e: unknown, field: string) => (e instanceof ApiError ? e.errors[field]?.[0] : undefined);
