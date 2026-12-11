import { useQuery } from '@tanstack/react-query';
import { LeaveHistoryDrawer } from '@/components/LeaveHistory';
import { ChevronLeft, ChevronRight, Fingerprint, Plane, Smartphone, Timer } from 'lucide-react';
import { useState } from 'react';
import { DayChip, DayDetail, isRestDay } from '@/components/attendance';
import { MonthGrid } from '@/components/MonthGrid';
import { CoverRequestsCard, MyRequestsCard, RequestModal, type Ask } from '@/components/MyRequests';
import { Button, Card, Drawer, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { useTenantUser } from '@/lib/auth';
import { fmt, iso, monthKey, parse } from '@/lib/format';
import type { Balance, Day, GridRow, MonthlyRow } from '@/lib/types';
import { tr } from '@/lib/i18n';

export function MyAttendancePage() {
  const me = useTenantUser();
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [open, setOpen] = useState<Day | null>(null);
  const from = `${month}-01`;
  const to = iso(new Date(parse(from).getFullYear(), parse(from).getMonth() + 1, 0));
  const grid = useQuery({ queryKey: ['my-grid', month], queryFn: () => api<{ data: GridRow[] }>('/reports/grid', { query: { from, to, user_id: me.user.id } }).then((r) => r.data[0]) });
  const summary = useQuery({ queryKey: ['my-monthly', month], queryFn: () => api<{ data: MonthlyRow[] }>('/reports/monthly', { query: { month, user_id: me.user.id } }).then((r) => r.data[0]) });
  const [history, setHistory] = useState<Balance | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const balances = useQuery({ queryKey: ['balances', 'me'], queryFn: () => api<{ data: Balance[] }>('/leave/balances').then((r) => r.data) });
  const shift = (n: number) => { const d = parse(from); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };
  const s = summary.data;
  const dayOf = (k: string) => grid.data?.days.find((d) => d.date === k);

  return (
    <div className="pb-10">
      <PageHeader title={tr('My Attendance')} subtitle={tr('Your days, hours and requests. Check in and out with the mobile app.')} actions={
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => shift(-1)} aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></Button>
          <div className="min-w-40 text-center text-[15px] font-semibold text-ink">{fmt.month(month)}</div>
          <Button variant="ghost" size="sm" onClick={() => shift(1)} aria-label={tr('Next month')}><ChevronRight className="size-4" /></Button>
        </div>
      } />
      <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:px-6 lg:grid-cols-5">
        {[[tr('Present'), s ? `${s.present_days}/${s.working_days_to_date}` : '—'], [tr('Late'), s?.late_count ?? '—'], [tr('Absent'), s?.absent_days ?? '—'], [tr('Leave'), s?.leave_days ?? '—'], [tr('Worked'), s ? fmt.hm(s.worked_minutes) : '—']].map(([l, v]) => (
          <Card key={l as string} className="p-4"><div className="text-[13px] text-muted">{l}</div><div className="mt-1 text-2xl font-semibold text-ink tabular-nums">{v}</div></Card>
        ))}
      </div>
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[1fr_340px]">
        <div className="overflow-x-auto"><div className="min-w-[720px]">
          <MonthGrid month={month} isRest={(k) => { const d = dayOf(k); return d ? isRestDay(d) : false; }} render={(k) => { const d = dayOf(k); return d && d.status !== 'upcoming' ? <button onClick={() => setOpen(d)} className="block text-left"><DayChip day={d} /></button> : null; }} />
        </div></div>
        <div className="space-y-4">
          <Card className="p-5">
            <div className="text-[15px] font-semibold text-ink">{tr('Leave balance')}</div>
            <div className="mt-4 space-y-4">
              {balances.data?.map((b) => (
                <button key={b.leave_type_id} type="button" className="block w-full rounded-lg text-left hover:bg-subtle/60" title={tr('History')} onClick={() => setHistory(b)}>
                  <div className="flex justify-between text-sm"><span className="font-medium text-ink">{tr(b.name)}</span><span className="text-muted"><b className="text-ink">{b.remaining}</b> / {b.entitled}</span></div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle"><div className="h-full rounded-full" style={{ width: `${b.entitled ? (b.remaining / b.entitled) * 100 : 0}%`, background: b.color ?? '#8b5cf6' }} /></div>
                </button>
              ))}
            </div>
          </Card>
          <CoverRequestsCard />
          <MyRequestsCard onAsk={setAsk} />
          <Card className="flex items-center gap-3 p-5"><Smartphone className="size-8 shrink-0 text-brand-500" /><div className="text-sm text-muted">{tr('Check in and out with the')} <b className="text-ink">{tr('KHCOLO Atten')}</b> {tr('app.')}</div></Card>
        </div>
      </div>
      <Drawer
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? fmt.dayLong(open.date) : ''}
        footer={open && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<Fingerprint className="size-4" />} onClick={() => { setAsk({ kind: 'missed', date: open.date }); setOpen(null); }}>{tr('Fix a missed punch')}</Button>
            <Button size="sm" icon={<Timer className="size-4" />} onClick={() => { setAsk({ kind: 'overtime', date: open.date }); setOpen(null); }}>{tr('Request overtime')}</Button>
            <Button size="sm" icon={<Plane className="size-4" />} onClick={() => { setAsk({ kind: 'leave', date: open.date }); setOpen(null); }}>{tr('Request leave')}</Button>
          </div>
        )}
      >{open && <DayDetail day={open} />}</Drawer>
      {ask && <RequestModal ask={ask} balances={balances.data ?? []} onClose={() => setAsk(null)} />}
      <LeaveHistoryDrawer balanceId={history?.balance_id ?? null} title={history ? tr(history.name) : ''} onClose={() => setHistory(null)} />
    </div>
  );
}
