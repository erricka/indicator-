import { RequestsBoard } from '@/components/Requests';
import { Chip, PageHeader } from '@/components/ui';
import { fmt } from '@/lib/format';
import type { Correction } from '@/lib/types';

export function MissedPage() {
  return (
    <div className="pb-10">
      <PageHeader title="Missed Punch" subtitle="Staff who forgot to check in or out ask for a fix. Approving adds the punch to their record, with an audit trail." />
      <RequestsBoard<Correction>
        endpoint="/corrections"
        queryKey="corrections"
        noun="missed-punch"
        summary={(r) => (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.punch_type === 'in' ? 'Check in' : 'Check out'} at {r.requested_time}</span>
            <span>· {fmt.dayShort(r.work_date)}{r.session ? ` · ${r.session}` : ''}</span>
            {r.type && <Chip tone={r.type.code === 'forget' ? 'amber' : 'blue'}>{r.type.name}</Chip>}
          </span>
        )}
        detail={(r) => [
          ['Day', fmt.dayLong(r.work_date)],
          ['Session', r.session ?? 'Extra punch'],
          ['Punch', `${r.punch_type === 'in' ? 'Check in' : 'Check out'} at ${r.requested_time}`],
          ['Type', r.type?.name ?? '—'],
        ]}
      />
    </div>
  );
}
