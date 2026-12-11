import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';

import { AuditList, type AuditEntry } from '@/components/AuditTrail';
import { Button, Card, Input, PageHeader, Select, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuditLookups } from '@/lib/auditLookups';
import { useTenantUser } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { Paged } from '@/lib/types';

/** What the filter offers; values are action prefixes. */
const AREAS: [string, string][] = [
  ['', 'All changes'], ['employee.', 'People'], ['department.', 'Structure'], ['timetable.', 'Working hours'], ['shift.', 'Shifts'],
  ['roster.', 'Roster'], ['holiday', 'Holidays'], ['site.', 'Work sites'], ['setting.', 'Settings'], ['leave_', 'Leave'],
  ['missed_punch_type.', 'Missed-punch types'], ['announcement.', 'Announcements'],
];

/** Admins: who changed what in the company, with before / after values. */
export function AuditLogPage() {
  const me = useTenantUser();
  const lookups = useAuditLookups();
  const [area, setArea] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim(), 300);
  const log = useQuery({
    queryKey: ['audit-log', area, term, from, to, page],
    placeholderData: keepPreviousData,
    queryFn: () => api<Paged<AuditEntry>>('/audit-log', { query: { action: area || undefined, search: term || undefined, from: from || undefined, to: to || undefined, page, per_page: 50 } }),
  });
  const reset = <T,>(set: (v: T) => void) => (v: T) => (set(v), setPage(1));
  const meta = log.data?.meta;

  return (
    <div className="pb-10">
      <PageHeader title={tr('Audit Log')} subtitle={tr('Every change to people, structure, working hours, holidays, sites and settings: who made it, when, and what it was before.')} />
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-6">
        <Select value={area} onChange={(e) => reset(setArea)(e.target.value)} className="w-48" aria-label={tr('Area')}>
          {AREAS.map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
        </Select>
        <Input icon={<Search className="size-4" />} value={search} onChange={(e) => reset(setSearch)(e.target.value)} placeholder={tr('Search people or items')} className="w-60" />
        <div className="flex items-center gap-2 text-sm text-muted">
          <Input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} aria-label={tr('From')} className="w-40" />
          <span>–</span>
          <Input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} aria-label={tr('To')} className="w-40" />
        </div>
        {meta && <div className="ml-auto text-sm text-muted">{tr('{n} changes', { n: meta.total })}</div>}
      </div>
      <div className="px-4 sm:px-6">
        {log.isLoading ? (
          <Card className="space-y-3 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</Card>
        ) : (
          <AuditList entries={log.data?.data ?? []} lookups={lookups} timeZone={me.tenant.timezone} />
        )}
        {meta && meta.last_page > 1 && (
          <div className="mt-4 flex items-center justify-center gap-3">
            <Button size="sm" icon={<ChevronLeft className="size-4" />} disabled={page <= 1} onClick={() => setPage(page - 1)}>{tr('Newer')}</Button>
            <span className="text-sm text-muted">{tr('Page {page} of {pages}', { page, pages: meta.last_page })}</span>
            <Button size="sm" iconRight={<ChevronRight className="size-4" />} disabled={page >= meta.last_page} onClick={() => setPage(page + 1)}>{tr('Older')}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
