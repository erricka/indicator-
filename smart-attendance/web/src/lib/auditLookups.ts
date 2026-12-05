import { useQuery } from '@tanstack/react-query';

import type { AuditLookups } from '@/components/AuditTrail';
import { api } from '@/lib/api';
import { useDepartments, useShifts, useSites, useTimetables } from '@/lib/hooks';
import type { Employee } from '@/lib/types';

/** Turns ids in audit changes (units, shifts, sessions, sites, people) into names. */
export function useAuditLookups(): AuditLookups {
  const departments = useDepartments();
  const shifts = useShifts();
  const timetables = useTimetables();
  const sites = useSites();
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });
  const by = <T extends { id: number; name: string }>(rows?: T[]) => (id: number) => rows?.find((r) => r.id === id)?.name;
  const unit = by(departments.data);
  const shift = by(shifts.data);
  const person = by(people.data);
  return {
    department_id: unit, parent_id: unit, department_ids: unit,
    shift_id: shift, default_shift_id: shift,
    timetable_id: by(timetables.data), timetable_ids: by(timetables.data),
    location_id: by(sites.data), location_ids: by(sites.data),
    head_user_id: person, user_id: person, user_ids: person, created_by: person,
  };
}
