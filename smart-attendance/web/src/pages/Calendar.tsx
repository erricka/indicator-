import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { MonthGrid } from '@/components/MonthGrid';
import { Avatar, Button, Card, Chip, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt, monthKey, parse } from '@/lib/format';
import type { Holiday, LeaveRequest, Paged } from '@/lib/types';
import { tr, lang } from '@/lib/i18n';

export function CalendarPage() {
  const { can } = useAuth();
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const year = Number(month.slice(0, 4));
  const holidays = useQuery({ queryKey: ['holidays', year, 'active'], queryFn: () => api<{ data: Holiday[] }>('/holidays', { query: { year } }).then((r) => r.data.filter((h) => h.active !== false)) });
  const days = useQuery({ queryKey: ['my-calendar', month], queryFn: () => api<{ data: { date: string; working: boolean; reason: string | null }[] }>('/calendar', { query: { month } }).then((r) => r.data) });
  const leave = useQuery({
    queryKey: ['leave', 'calendar', month],
    queryFn: () => api<Paged<LeaveRequest>>('/leave/requests', { query: { scope: can('requests.approve') ? 'team' : 'mine', status: 'approved,pending', per_page: 100 } }).then((r) => r.data),
  });
  const shift = (n: number) => { const d = parse(`${month}-01`); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };
  const holidayOn = (k: string) => holidays.data?.find((h) => h.date.slice(0, 10) === k);
  const leaveOn = (k: string) => (leave.data ?? []).filter((l) => l.start_date <= k && l.end_date >= k);
  const monthHolidays = (holidays.data ?? []).filter((h) => h.date.startsWith(month));

  return (
    <div className="pb-10">
      <PageHeader title={tr('Calendar')} subtitle={tr('Public holidays, weekends and who is away.')} actions={
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => shift(-1)} aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></Button>
          <div className="min-w-40 text-center text-[15px] font-semibold text-ink">{fmt.month(month)}</div>
          <Button variant="ghost" size="sm" onClick={() => shift(1)} aria-label={tr('Next month')}><ChevronRight className="size-4" /></Button>
        </div>
      } />
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[1fr_300px]">
        <div className="overflow-x-auto"><div className="min-w-[760px]">
          <MonthGrid
            month={month}
            isRest={(k) => { const d = days.data?.find((x) => x.date === k); return d ? !d.working : !!holidayOn(k); }}
            render={(k) => {
              const h = holidayOn(k);
              const away = leaveOn(k);
              return (
                <div className="space-y-1">
                  {h && <div className="truncate rounded-md bg-blue-50 px-1.5 py-1 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" title={h.local_name ?? h.name}>{lang === 'km' && h.local_name ? h.local_name : h.name}</div>}
                  {away.slice(0, 3).map((l) => (
                    <div key={l.id} className="flex items-center gap-1.5 truncate rounded-md px-1 py-0.5 text-[11px] font-medium text-ink-2" title={`${l.user?.name} · ${tr(l.type.name)} (${l.status})`} style={{ background: `${l.type.color ?? '#8b5cf6'}1f` }}>
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: l.type.color ?? '#8b5cf6', opacity: l.status === 'pending' ? 0.45 : 1 }} />
                      <span className="truncate">{l.user?.name.split(' ')[0]}{l.part !== 'full' ? ` · ${l.part === 'am' ? 'AM' : l.part === 'pm' ? 'PM' : 'hrs'}` : ''}</span>
                    </div>
                  ))}
                  {away.length > 3 && <div className="px-1 text-[11px] text-muted">{tr('+{n} more', { n: away.length - 3 })}</div>}
                </div>
              );
            }}
          />
        </div></div>
        <div className="space-y-4">
          <Card className="p-5">
            <div className="text-[15px] font-semibold text-ink">{tr('Holidays this month')}</div>
            <div className="mt-3 space-y-3">
              {monthHolidays.length === 0 && <div className="text-sm text-muted">{tr('None.')}</div>}
              {monthHolidays.map((h) => (
                <div key={h.id} className="flex items-center gap-3">
                  <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-center text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"><div className="text-[15px] leading-none font-bold">{parse(h.date).getDate()}</div></div>
                  <div className="min-w-0"><div className="truncate text-sm font-semibold text-ink">{lang === 'km' && h.local_name ? h.local_name : h.name}</div><div className="truncate text-xs text-muted">{h.local_name ?? fmt.weekday(h.date)}</div></div>
                </div>
              ))}
            </div>
          </Card>
          <Card className="p-5">
            <div className="text-[15px] font-semibold text-ink">{tr('Away this month')}</div>
            <div className="mt-3 space-y-3">
              {(leave.data ?? []).filter((l) => l.end_date >= `${month}-01` && l.start_date <= `${month}-31`).slice(0, 8).map((l) => (
                <div key={l.id} className="flex items-center gap-3">
                  <Avatar name={l.user?.name ?? '?'} size={32} />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-ink">{l.user?.name}</div><div className="truncate text-xs text-muted">{tr(l.type.name)} · {fmt.range(l.start_date, l.end_date)}</div></div>
                  {l.status === 'pending' && <Chip tone="amber">{tr('Pending')}</Chip>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
