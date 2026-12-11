import { RequestsBoard } from '@/components/Requests';
import { PageHeader } from '@/components/ui';
import { fmt } from '@/lib/format';
import type { Overtime } from '@/lib/types';
import { tr } from '@/lib/i18n';

export function OvertimePage() {
  return (
    <div className="pb-10">
      <PageHeader title={tr('Overtime')} subtitle={tr('Approved overtime is added to the monthly report and the timesheet export.')} />
      <RequestsBoard<Overtime>
        endpoint="/overtime"
        queryKey="overtime"
        noun="overtime"
        summary={(r) => (
          <span>
            <b className="font-semibold">{fmt.hours(r.minutes)}</b> · {fmt.dayShort(r.work_date)} · {r.start_time}–{r.end_time}
          </span>
        )}
        detail={(r) => [
          [tr('Day'), fmt.dayLong(r.work_date)],
          [tr('Time'), `${r.start_time} – ${r.end_time}`],
          [tr('Duration'), fmt.hours(r.minutes)],
        ]}
      />
    </div>
  );
}
