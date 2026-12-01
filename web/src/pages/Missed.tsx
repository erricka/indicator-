import { RequestsBoard } from '@/components/Requests';
import { Chip, PageHeader } from '@/components/ui';
import { fmt } from '@/lib/format';
import type { Correction } from '@/lib/types';
import { tr } from '@/lib/i18n';

export function MissedPage() {
  return (
    <div className="pb-10">
      <PageHeader title={tr('Missed Punch')} subtitle={tr('Staff who forgot to check in or out ask for a fix. Approving adds the punch to their record, with an audit trail.')} />
      <RequestsBoard<Correction>
        endpoint="/corrections"
        queryKey="corrections"
        noun="missed-punch"
        summary={(r) => (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.punch_type === 'in' ? tr('Check in') : tr('Check out')} at {r.requested_time}</span>
            <span>· {fmt.dayShort(r.work_date)}{r.session ? ` · ${r.session}` : ''}</span>
            {r.type && <Chip tone={r.type.code === 'forget' ? 'amber' : 'blue'}>{tr(r.type.name)}</Chip>}
          </span>
        )}
        detail={(r) => [
          [tr('Day'), fmt.dayLong(r.work_date)],
          [tr('Session'), r.session ?? tr('Extra punch')],
          [tr('Punch'), tr(r.punch_type === 'in' ? 'Check in at {time}' : 'Check out at {time}', { time: r.requested_time })],
          [tr('Type'), r.type?.name ?? '—'],
        ]}
      />
    </div>
  );
}
