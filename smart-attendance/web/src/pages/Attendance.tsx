import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CircleCheck, CloudDownload, Filter, Plane, Search, TimerOff, UserX, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DayChip, DayDetail, isRestDay, STATUS_META } from '@/components/attendance';
import { DatePicker } from '@/components/DatePicker';
import { Avatar, Button, Card, Checkbox, cx, Drawer, Empty, Field, PageHeader, Select, Skeleton, StatCard, useToast } from '@/components/ui';
import { api, download } from '@/lib/api';
import { addDays, fmt, iso, parse } from '@/lib/format';
import { useDebounced, useDepartments, useSites } from '@/lib/hooks';
import type { Dashboard, Day, DayStatus, GridRow, PersonRef } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { tr } from '@/lib/i18n';

const FILTERS: { key: string; label: string; statuses: DayStatus[] }[] = [
  { key: 'present', label: tr('Present'), statuses: ['present', 'in_progress'] },
  { key: 'late', label: tr('Late'), statuses: ['late', 'early', 'incomplete'] },
  { key: 'leave', label: tr('Leave'), statuses: ['leave'] },
  { key: 'absent', label: tr('Absent'), statuses: ['absent'] },
  { key: 'active', label: tr('Active'), statuses: ['in_progress'] },
];

export function AttendancePage() {
  const { can } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState(() => iso(new Date()));
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [site, setSite] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [detail, setDetail] = useState<{ person: PersonRef; day: Day } | null>(null);
  const [exporting, setExporting] = useState(false);
  const term = useDebounced(search);
  const departments = useDepartments();
  const sites = useSites(can('settings.manage'));

  // Seven days ending on the chosen date, so "today" sits at the right like the design.
  const to = date;
  const from = iso(addDays(parse(date), -6));
  const weekDays = Array.from({ length: 7 }, (_, i) => iso(addDays(parse(from), i)));

  const dashboard = useQuery({ queryKey: ['dashboard', date, department], queryFn: () => api<{ data: Dashboard }>('/dashboard', { query: { date, department_id: department } }).then((r) => r.data) });
  const grid = useQuery({
    queryKey: ['grid', from, to, department, site, term],
    queryFn: () => api<{ data: GridRow[] }>('/reports/grid', { query: { from, to, department_id: department, location_id: site, search: term } }).then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const rows = useMemo(() => {
    const data = grid.data ?? [];
    if (statusFilters.length === 0) return data;
    const wanted = FILTERS.filter((f) => statusFilters.includes(f.key)).flatMap((f) => f.statuses);
    return data.filter((r) => r.days.some((d) => wanted.includes(d.status)));
  }, [grid.data, statusFilters]);

  const t = dashboard.data?.totals;
  const filterCount = statusFilters.length + (department ? 1 : 0) + (site ? 1 : 0);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await download('/reports/export', { type: 'daily', month: date.slice(0, 7), department_id: department, location_id: site }, 'attendance.csv');
    } catch {
      toast('error', tr('Could not download the report.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Employee Attendance')}
        subtitle={tr('Analyse attendance records of employee')}
        actions={<Button variant="primary" onClick={exportCsv} loading={exporting} iconRight={<CloudDownload className="size-[18px]" />}>{tr('Download')}</Button>}
      />
      <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 xl:grid-cols-4 xl:gap-4">
        <StatCard icon={<CircleCheck className="size-[18px]" />} label={tr('Present Today')} value={t ? fmt.two(t.attended) : '—'} caption={t && tr('{n} People Remaining', { n: Math.max(0, t.active_employees - t.attended - t.holiday - t.day_off) })} />
        <StatCard icon={<TimerOff className="size-[18px]" />} label={tr('Late Entry')} value={t ? fmt.two(t.late) : '—'} caption={t && tr('{n} People are on Time', { n: Math.max(0, t.attended - t.late) })} />
        <StatCard icon={<Plane className="size-[18px]" />} label={tr('On Leave')} value={t ? fmt.two(t.on_leave) : '—'} caption={tr('Approved Leave')} />
        <StatCard icon={<UserX className="size-[18px]" />} label={tr('Absent')} value={t ? fmt.two(t.absent) : '—'} caption={t && t.not_yet > 0 ? tr('{n} not checked in yet', { n: t.not_yet }) : tr('Without Informing')} />
      </div>

      <Card className="mx-4 mt-6 overflow-hidden sm:mx-6">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
            <Search className="size-[18px] text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search anything ...')} className="h-9 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted" />
          </div>
          <div className="relative">
            <Button icon={<Filter className="size-4" />} onClick={() => setFilterOpen((o) => !o)}>
              {tr('Filter')} {filterCount > 0 && fmt.two(filterCount)}
            </Button>
            {filterOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setFilterOpen(false)} />
                <div className="animate-pop absolute right-0 z-40 mt-2 w-72 space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-pop">
                  <Field label={tr('Department')}>
                    <Select value={department} onChange={(e) => setDepartment(e.target.value)}>
                      <option value="">{tr('All departments')}</option>
                      {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </Select>
                  </Field>
                  {sites.data && (
                    <Field label={tr('Work site')}>
                      <Select value={site} onChange={(e) => setSite(e.target.value)}>
                        <option value="">{tr('All sites')}</option>
                        {sites.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </Select>
                    </Field>
                  )}
                  <div>
                    <div className="mb-2 text-[13px] font-semibold text-ink-2">{tr('Show people who were')}</div>
                    <div className="space-y-2">
                      {FILTERS.map((f) => (
                        <Checkbox key={f.key} label={f.label} checked={statusFilters.includes(f.key)} onChange={(v) => setStatusFilters((s) => (v ? [...s, f.key] : s.filter((x) => x !== f.key)))} />
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setDate(iso(addDays(parse(date), -7)))} className="grid size-10 place-items-center rounded-[10px] text-muted hover:bg-subtle" aria-label={tr('Previous week')}><ChevronLeft className="size-4" /></button>
            <DatePicker value={date} onChange={setDate} />
            <button onClick={() => setDate(iso(addDays(parse(date), 7)))} className="grid size-10 place-items-center rounded-[10px] text-muted hover:bg-subtle" aria-label={tr('Next week')}><ChevronRight className="size-4" /></button>
          </div>
        </div>
        {filterCount > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
            {department && <FilterTag label={departments.data?.find((d) => String(d.id) === department)?.name ?? tr('Department')} onRemove={() => setDepartment('')} />}
            {site && <FilterTag label={sites.data?.find((s) => String(s.id) === site)?.name ?? tr('Site')} onRemove={() => setSite('')} />}
            {statusFilters.map((k) => <FilterTag key={k} label={FILTERS.find((f) => f.key === k)!.label} onRemove={() => setStatusFilters((s) => s.filter((x) => x !== k))} />)}
          </div>
        )}

        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[1080px] border-collapse text-left">
            <thead>
              <tr className="bg-subtle text-[14px] font-medium text-ink-2">
                <th className="sticky left-0 z-10 w-[230px] bg-subtle px-4 py-3 font-medium">{tr('Employee')}</th>
                {weekDays.map((d) => (
                  <th key={d} className={cx('border-l border-line px-4 py-3 font-medium', d === iso(new Date()) && 'text-brand-600 dark:text-brand-200')}>
                    {fmt.weekday(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.isLoading &&
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-4 py-5"><Skeleton className="h-9 w-44" /></td>
                    {weekDays.map((d) => <td key={d} className="border-l border-line px-4"><Skeleton className="h-7 w-20" /></td>)}
                  </tr>
                ))}
              {rows.map((r) => (
                <tr key={r.user.id} className="group border-t border-line">
                  <td className="sticky left-0 z-10 bg-surface px-4 py-4 group-hover:bg-subtle/60">
                    <div className="flex items-center gap-3">
                      <Avatar name={r.user.name} size={40} />
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-medium text-ink">{r.user.name}</div>
                        <div className="truncate text-[13px] text-muted">{r.user.position ?? r.user.department}</div>
                      </div>
                    </div>
                  </td>
                  {r.days.map((d) => (
                    <td key={d.date} className={cx('h-[92px] border-l border-line px-4 py-3 align-top', isRestDay(d) && 'hatch', d.date === iso(new Date()) && !isRestDay(d) && 'bg-subtle/70')}>
                      <button onClick={() => d.status !== 'upcoming' && setDetail({ person: r.user, day: d })} className="flex h-full w-full flex-col items-start gap-2.5 text-left">
                        <span className="text-sm font-medium text-ink-2">{parse(d.date).getDate()}</span>
                        <DayChip day={d} />
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!grid.isLoading && rows.length === 0 && <Empty icon={<Search className="size-5" />} title={tr('No one matches')} body={tr('Try another name, department or filter.')} />}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-4 py-3 text-[13px] text-muted">
          <span>{tr('{n} people', { n: rows.length })} · {fmt.day(from)} – {fmt.day(to)}</span>
          <span className="ml-auto flex flex-wrap gap-4">
            {(['present', 'late', 'leave', 'absent', 'in_progress'] as DayStatus[]).map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className={cx('size-2.5 rounded-sm', { present: 'bg-emerald-500', late: 'bg-amber-500', leave: 'bg-violet-500', absent: 'bg-red-500', in_progress: 'bg-teal-500' }[s as 'present'])} />
                {STATUS_META[s].label}
              </span>
            ))}
            <span className="flex items-center gap-1.5"><span className="hatch size-2.5 rounded-sm border border-line" /> {tr('Weekend / holiday')}</span>
          </span>
        </div>
      </Card>

      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail ? fmt.dayLong(detail.day.date) : ''} description={detail?.person.name}>
        {detail && (
          <DayDetail
            day={detail.day}
            person={
              <div className="flex items-center gap-3 rounded-2xl border border-line p-3">
                <Avatar name={detail.person.name} size={44} />
                <div>
                  <div className="font-semibold text-ink">{detail.person.name}</div>
                  <div className="text-[13px] text-muted">{detail.person.employee_code} · {detail.person.position ?? detail.person.department}</div>
                </div>
              </div>
            }
          />
        )}
      </Drawer>
    </div>
  );
}

function FilterTag({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-subtle pr-2 pl-2.5 text-sm font-medium text-ink-2">
      {label}
      <button onClick={onRemove} aria-label={`Remove ${label}`} className="text-muted hover:text-ink"><X className="size-3.5" /></button>
    </span>
  );
}
