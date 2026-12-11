import { useQuery } from '@tanstack/react-query';

import { AuditList, type AuditEntry } from '@/components/AuditTrail';
import { Chip, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuditLookups } from '@/lib/auditLookups';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import type { JobPeriod, Paged } from '@/lib/types';

const ROLE: Record<JobPeriod['role'], string> = { admin: 'Admin', supervisor: 'Supervisor', staff: 'Staff' };
const date = (d: string) => `${fmt.day(d)} ${d.slice(0, 4)}`;

/** A person's job periods, newest first: unit, position, role, shift and status. */
export function JobHistory({ userId }: { userId: number }) {
  const q = useQuery({ queryKey: ['job-history', userId], queryFn: () => api<{ data: JobPeriod[] }>(`/employees/${userId}/history`).then((r) => r.data) });
  if (q.isLoading) return <Skeleton className="h-20" />;
  const rows = q.data ?? [];
  if (rows.length === 0) return <div className="text-[13px] text-muted">{tr('No job history yet.')}</div>;
  return (
    <ol className="relative space-y-3 border-l border-line pl-5">
      {rows.map((p, i) => (
        <li key={p.id} className="relative">
          <span className={`absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-surface ${i === 0 ? 'bg-brand-500' : 'bg-line-strong'}`} />
          <div className="text-xs font-medium text-muted">
            {p.effective_to ? `${date(p.effective_from)} – ${date(p.effective_to)}` : tr('Since {date}', { date: date(p.effective_from) })}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
            <span className="font-semibold">{p.position || tr('No position')}</span>
            {p.department && <span className="text-muted">· {p.department.name}</span>}
            <Chip tone={p.role === 'admin' ? 'purple' : p.role === 'supervisor' ? 'blue' : 'gray'}>{tr(ROLE[p.role])}</Chip>
            {p.status === 'inactive' && <Chip tone="red">{tr('Inactive')}</Chip>}
          </div>
          <div className="mt-0.5 text-xs text-muted">{p.shift ? `${tr('Shift')}: ${p.shift.name}` : tr('Default working hours')}</div>
          {p.reason && <div className="mt-1 text-[13px] text-ink-2">“{p.reason}”</div>}
          {p.changed_by && <div className="mt-0.5 text-xs text-muted">{tr('Recorded by {name}', { name: p.changed_by.name })}</div>}
        </li>
      ))}
    </ol>
  );
}

/** Admins: the audit entries about one person (every field that changed, by whom). */
export function RecordChanges({ userId, timeZone }: { userId: number; timeZone: string }) {
  const lookups = useAuditLookups();
  const q = useQuery({
    queryKey: ['audit-log', 'employee', userId],
    queryFn: () => api<Paged<AuditEntry>>('/audit-log', { query: { type: 'employee', subject_id: userId, per_page: 20 } }).then((r) => r.data),
  });
  if (q.isLoading) return <Skeleton className="h-16" />;
  return <AuditList entries={q.data ?? []} lookups={lookups} timeZone={timeZone} />;
}

