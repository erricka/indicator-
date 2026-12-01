import { useQuery } from '@tanstack/react-query';

import { Chip, Drawer, Skeleton, cx, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import type { LeaveHistory, LeaveLedgerRow } from '@/lib/types';

const KIND: Record<LeaveLedgerRow['kind'], { label: string; tone: Tone }> = {
  grant: { label: 'Yearly entitlement', tone: 'green' },
  opening: { label: 'Opening balance', tone: 'gray' },
  opening_use: { label: 'Used before the history started', tone: 'gray' },
  adjustment: { label: 'Adjusted by HR', tone: 'purple' },
  policy: { label: 'Leave type changed', tone: 'purple' },
  use: { label: 'Leave taken', tone: 'amber' },
  return: { label: 'Leave given back', tone: 'blue' },
};
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt.days(Math.abs(n))}`;

/** Every change to one leave balance, newest first, with what was left after each. */
export function LeaveHistoryDrawer({ balanceId, title, onClose }: { balanceId: number | null; title: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['leave-history', balanceId],
    enabled: balanceId !== null,
    queryFn: () => api<{ data: LeaveHistory }>(`/leave/balances/${balanceId}/history`).then((r) => r.data),
  });
  const h = q.data;
  return (
    <Drawer open={balanceId !== null} onClose={onClose} title={title} description={h ? `${fmt.day(h.period_start)} ${h.period_start.slice(0, 4)} – ${fmt.day(h.period_end)} ${h.period_end.slice(0, 4)}` : undefined}>
      {q.isLoading || !h ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[[tr('Entitled'), h.entitled], [tr('Used'), h.used], [tr('Left'), Math.round((h.entitled - h.used) * 100) / 100]].map(([l, v]) => (
              <div key={l as string} className="rounded-xl border border-line bg-subtle px-2 py-3"><div className="text-xs text-muted">{l}</div><div className="text-xl font-semibold text-ink tabular-nums">{v}</div></div>
            ))}
          </div>
          <p className="text-xs text-muted">{tr('Every change is kept: nothing here can be edited or removed.')}</p>
          <ol className="space-y-2">
            {[...h.transactions].reverse().map((t) => {
              const k = KIND[t.kind] ?? { label: t.kind, tone: 'gray' as Tone };
              return (
                <li key={t.id} className="rounded-xl border border-line bg-surface p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Chip tone={k.tone}>{tr(k.label)}</Chip>
                      {t.request && <div className="mt-1.5 text-[13px] text-ink-2">{fmt.range(t.request.start_date, t.request.end_date)}</div>}
                      {t.reason && <div className="mt-1.5 text-[13px] text-ink-2">“{t.reason}”</div>}
                      <div className="mt-1 text-xs text-muted">{fmt.ago(t.at)}{t.actor ? ` · ${t.actor.name}` : ''}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={cx('text-sm font-semibold tabular-nums', t.days > 0 ? 'text-emerald-600' : t.days < 0 ? 'text-amber-600' : 'text-muted')}>{signed(t.days)}</div>
                      <div className="text-xs text-muted">{tr('{n} left', { n: t.remaining_after })}</div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Drawer>
  );
}
