import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownUp, ChevronLeft, ChevronRight, ClipboardList, FileSpreadsheet, FileText, Info, Printer, Search, X } from 'lucide-react';
import { Link } from 'react-router';
import { useMemo, useState, type ReactNode } from 'react';
import { STATUS_META } from '@/components/attendance';
import { Avatar, Button, Card, Chip, cx, Input, PageHeader, Select, Skeleton, Tabs, useToast } from '@/components/ui';
import { api, download } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt, iso, monthKey, parse } from '@/lib/format';
import { useDebounced, useDepartments, useShifts, useSites } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { Day, LeaveType, MonthlyRow, PersonRef } from '@/lib/types';

type SortKey = 'name' | 'present_days' | 'absent_days' | 'late_count' | 'leave_days' | 'worked_minutes' | 'attendance_rate';
type View = 'monthly' | 'daily';
type Issue = 'late' | 'early' | 'absent' | 'missing' | 'leave';
type DailyRow = Pick<Day, 'date' | 'status' | 'punches' | 'holiday' | 'leave' | 'worked_minutes' | 'overtime_minutes' | 'late_count' | 'late_minutes' | 'early_count' | 'early_minutes' | 'missing_punches'> & { user: PersonRef };
type Daily = { data: DailyRow[]; meta: { from: string; to: string; total: number; current_page: number; last_page: number }; totals: Record<Issue | 'days', number> };

const ISSUES: { value: Issue; label: string; tone: string }[] = [
  { value: 'late', label: tr('Late'), tone: 'text-amber-600' },
  { value: 'early', label: tr('Left early'), tone: 'text-amber-600' },
  { value: 'absent', label: tr('Absent'), tone: 'text-red-600' },
  { value: 'missing', label: tr('Missing punch'), tone: 'text-amber-600' },
  { value: 'leave', label: tr('On leave'), tone: 'text-purple-600' },
];

export function ReportsPage() {
  const { can, me } = useAuth();
  const toast = useToast();
  const today = iso(new Date());
  const [view, setView] = useState<View>('monthly');
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [department, setDepartment] = useState('');
  const [site, setSite] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [status, setStatus] = useState('');
  const [leaveType, setLeaveType] = useState('');
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim());
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [busy, setBusy] = useState<string | null>(null);
  const wide = can('reports.all', 'reports.department');
  const departments = useDepartments();
  const shifts = useShifts();
  const sites = useSites(can('settings.manage'));
  const leaveTypes = useQuery({ queryKey: ['leave-types'], queryFn: () => api<{ data: LeaveType[] }>('/leave/types').then((r) => r.data) });

  const filters = { department_id: department, location_id: site, shift_id: shiftId, status, leave_type_id: leaveType, search };
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const monthly = useQuery({
    queryKey: ['monthly', month, filters],
    queryFn: () => api<{ data: MonthlyRow[] }>('/reports/monthly', { query: { month, ...filters } }).then((r) => r.data),
    enabled: view === 'monthly',
    placeholderData: keepPreviousData,
  });
  const daily = useQuery({
    queryKey: ['daily', from, to, filters, page],
    queryFn: () => api<Daily>('/reports/daily', { query: { from, to, page, ...filters } }),
    enabled: view === 'daily' && from <= to,
    placeholderData: keepPreviousData,
  });
  const moveMonth = (n: number) => { const d = parse(`${month}-01`); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };

  const rows = useMemo(() => {
    const data = [...(monthly.data ?? [])];
    return data.sort((a, b) => {
      const va = sort.key === 'name' ? a.user.name : (a[sort.key] ?? -1);
      const vb = sort.key === 'name' ? b.user.name : (b[sort.key] ?? -1);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [monthly.data, sort]);
  const totals = useMemo(() => {
    const d = monthly.data ?? [];
    const rated = d.filter((r) => r.attendance_rate !== null);
    return {
      rate: rated.length ? rated.reduce((a, r) => a + (r.attendance_rate ?? 0), 0) / rated.length : null,
      late: d.reduce((a, r) => a + r.late_count, 0),
      absent: d.reduce((a, r) => a + r.absent_days, 0),
      leave: d.reduce((a, r) => a + r.leave_days, 0),
      overtime: d.reduce((a, r) => a + r.overtime_minutes, 0),
      working: d[0]?.scheduled_days ?? 0,
    };
  }, [monthly.data]);

  const exportFile = async (format: 'xlsx' | 'csv') => {
    setBusy(format);
    try {
      const period = view === 'monthly' ? { month } : { from, to };
      await download('/reports/export', { type: view, format, ...period, ...filters }, `${view}.${format}`);
    } catch {
      toast('error', tr('Export failed.'));
    } finally {
      setBusy(null);
    }
  };
  const th = (key: SortKey, label: string, right = true) => (
    <th className={cx('px-4 py-3 font-medium', right && 'text-right')}>
      <button onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'name' ? 1 : -1 }))} className={cx('inline-flex items-center gap-1 hover:text-ink print:pointer-events-none', sort.key === key && 'text-ink')}>
        {label} <ArrowDownUp className="size-3 opacity-60 print:hidden" />
      </button>
    </th>
  );

  // What the printout says it shows.
  const name = (list: { id: number; name: string }[] | undefined, id: string) => list?.find((x) => String(x.id) === id)?.name;
  const applied = [
    name(departments.data, department), name(sites.data, site), name(shifts.data, shiftId),
    status && (ISSUES.find((i) => i.value === status)?.label ?? STATUS_META.present.label), name(leaveTypes.data, leaveType), search && `“${search}”`,
  ].filter(Boolean);
  const period = view === 'monthly' ? fmt.month(month) : fmt.range(from, to);
  const filtered = applied.length > 0;
  const clear = () => { setDepartment(''); setSite(''); setShiftId(''); setStatus(''); setLeaveType(''); setSearchText(''); setPage(1); };

  return (
    <div className="pb-10 print:pb-0">
      <div className="print:hidden">
        <PageHeader
          title={tr('Reports')}
          subtitle={tr('Monthly attendance per person. Weekends, public holidays, approved leave and rostered days off are never counted as absent.')}
          actions={
            <>
              <Link to={`/reports/sheet?month=${month}${department ? `&department=${department}` : ''}${wide ? '' : `&user=${me?.user.id ?? ''}`}`}>
                <Button icon={<ClipboardList className="size-4" />}>{tr('Attendance sheet')}</Button>
              </Link>
              <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>{tr('Print / PDF')}</Button>
              <Button icon={<FileText className="size-4" />} loading={busy === 'csv'} onClick={() => exportFile('csv')}>CSV</Button>
              <Button variant="primary" icon={<FileSpreadsheet className="size-4" />} loading={busy === 'xlsx'} onClick={() => exportFile('xlsx')}>{tr('Download Excel')}</Button>
            </>
          }
        />
      </div>
      <div className="hidden px-1 pb-4 print:block">
        <div className="text-sm text-muted">{me?.type === 'tenant' ? me.tenant.name : ''}</div>
        <h1 className="text-xl font-semibold text-ink">{view === 'monthly' ? tr('Monthly attendance summary') : tr('Daily attendance report')} · {period}</h1>
        {filtered && <div className="mt-1 text-sm text-ink-2">{applied.join(' · ')}</div>}
        <div className="mt-1 text-xs text-muted">{tr('Printed {date}', { date: fmt.dateLabel(today) })}</div>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-4 pb-3 sm:px-6 print:hidden">
        <Tabs<View> value={view} onChange={(v) => { setView(v); setPage(1); }} items={[{ value: 'monthly', label: tr('Monthly summary') }, { value: 'daily', label: tr('Daily report') }]} />
        {view === 'monthly' ? (
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-card">
            <button onClick={() => moveMonth(-1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></button>
            <div className="min-w-36 text-center text-sm font-semibold text-ink">{fmt.month(month)}</div>
            <button onClick={() => moveMonth(1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Next month')}><ChevronRight className="size-4" /></button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && reset(setFrom)(e.target.value)} aria-label={tr('From')} className="w-40" />
            <span className="text-muted">–</span>
            <Input type="date" value={to} min={from} onChange={(e) => e.target.value && reset(setTo)(e.target.value)} aria-label={tr('To')} className="w-40" />
          </div>
        )}
        {view === 'monthly' && <span className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-muted"><Info className="size-4" /> {tr('{n} working days this month', { n: totals.working })}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-6 print:hidden">
        {wide && (
          <Input icon={<Search className="size-4" />} value={searchText} onChange={(e) => { setSearchText(e.target.value); setPage(1); }} placeholder={tr('Name or employee ID')} className="w-52" />
        )}
        {wide && (
          <Select value={department} onChange={(e) => reset(setDepartment)(e.target.value)} className="w-48" aria-label={tr('Department')}>
            <option value="">{tr('All departments')}</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        )}
        {wide && can('settings.manage') && (
          <Select value={site} onChange={(e) => reset(setSite)(e.target.value)} className="w-44" aria-label={tr('Work site')}>
            <option value="">{tr('All sites')}</option>
            {sites.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        )}
        {wide && (
          <Select value={shiftId} onChange={(e) => reset(setShiftId)(e.target.value)} className="w-44" aria-label={tr('Shift')}>
            <option value="">{tr('All shifts')}</option>
            {shifts.data?.map((s) => <option key={s.id} value={s.id}>{tr(s.name)}</option>)}
          </Select>
        )}
        <Select value={status} onChange={(e) => reset(setStatus)(e.target.value)} className="w-44" aria-label={tr('Status')}>
          <option value="">{view === 'monthly' ? tr('Everyone') : tr('All working days')}</option>
          {ISSUES.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
          <option value="present">{STATUS_META.present.label}</option>
        </Select>
        <Select value={leaveType} onChange={(e) => reset(setLeaveType)(e.target.value)} className="w-44" aria-label={tr('Leave type')}>
          <option value="">{tr('Any leave type')}</option>
          {leaveTypes.data?.map((t) => <option key={t.id} value={t.id}>{tr(t.name)}</option>)}
        </Select>
        {filtered && <Button variant="ghost" icon={<X className="size-4" />} onClick={clear}>{tr('Clear filters')}</Button>}
      </div>

      {view === 'monthly' ? (
        <>
          <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:px-6 lg:grid-cols-5 print:grid-cols-5 print:px-0">
            {[
              [tr('Attendance rate'), totals.rate === null ? '—' : `${Math.round(totals.rate * 100)}%`],
              [tr('Late arrivals'), totals.late],
              [tr('Absent days'), totals.absent],
              [tr('Leave days'), Math.round(totals.leave * 10) / 10],
              [tr('Approved overtime'), fmt.hours(totals.overtime)],
            ].map(([l, v]) => (
              <Card key={l as string} className="p-4 print:p-2 print:shadow-none"><div className="text-[13px] text-muted">{l}</div><div className="mt-1.5 text-2xl font-semibold text-ink tabular-nums print:text-lg">{v}</div></Card>
            ))}
          </div>
          <ReportTable minWidth={1000}>
            <thead className="bg-subtle text-[13px] text-ink-2">
              <tr>
                {th('name', tr('Employee'), false)}
                <th className="px-4 py-3 text-right font-medium">{tr('Scheduled')}</th>
                {th('present_days', tr('Present'))}
                {th('absent_days', tr('Absent'))}
                {th('late_count', tr('Late'))}
                <th className="px-4 py-3 text-right font-medium">{tr('Early')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Missing')}</th>
                {th('leave_days', tr('Leave'))}
                {th('worked_minutes', tr('Worked'))}
                {th('attendance_rate', tr('Rate'))}
              </tr>
            </thead>
            <tbody>
              {monthly.isLoading && <LoadingRows cols={10} />}
              {!monthly.isLoading && rows.length === 0 && <EmptyRow cols={10} filtered={filtered} />}
              {rows.map((r) => (
                <tr key={r.user.id} className="break-inside-avoid border-t border-line hover:bg-subtle/50">
                  <td className="px-4 py-3"><Link to={`/reports/sheet?month=${month}&user=${r.user.id}`} title={tr('Attendance sheet')} className="hover:underline print:no-underline"><Person user={r.user} /></Link></td>
                  <td className="px-4 py-3 text-right text-muted tabular-nums">{r.working_days_to_date}/{r.scheduled_days}</td>
                  <td className="px-4 py-3 text-right font-semibold text-ink tabular-nums">{r.present_days}</td>
                  <td className={cx('px-4 py-3 text-right tabular-nums', r.absent_days ? 'font-semibold text-red-600' : 'text-muted')}>{r.absent_days}</td>
                  <td className={cx('px-4 py-3 text-right tabular-nums', r.late_count ? 'text-amber-600' : 'text-muted')}>{r.late_count}{r.late_minutes ? <span className="text-xs text-muted"> · {r.late_minutes}m</span> : null}</td>
                  <td className="px-4 py-3 text-right text-muted tabular-nums">{r.early_count}</td>
                  <td className="px-4 py-3 text-right text-muted tabular-nums">{r.missing_punches}</td>
                  <td className="px-4 py-3 text-right tabular-nums" title={Object.entries(r.leave_by_type).map(([k, v]) => `${k}: ${v}`).join(', ')}>{r.leave_days || <span className="text-muted">0</span>}</td>
                  <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{fmt.hm(r.worked_minutes)}</td>
                  <td className="px-4 py-3 text-right">
                    {r.attendance_rate === null ? <span className="text-muted">—</span> : (
                      <div className="flex items-center justify-end gap-2">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-subtle print:hidden"><div className={cx('h-full rounded-full', r.attendance_rate >= 0.95 ? 'bg-emerald-500' : r.attendance_rate >= 0.8 ? 'bg-amber-400' : 'bg-red-400')} style={{ width: `${r.attendance_rate * 100}%` }} /></div>
                        <span className="w-10 font-semibold text-ink tabular-nums">{Math.round(r.attendance_rate * 100)}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </ReportTable>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-6 print:grid-cols-6 print:px-0">
            <IssueCard label={tr('Working days')} value={daily.data?.totals.days} active={status === ''} onClick={() => reset(setStatus)('')} />
            {ISSUES.map((i) => (
              <IssueCard key={i.value} label={i.label} value={daily.data?.totals[i.value]} tone={i.tone} active={status === i.value} onClick={() => reset(setStatus)(status === i.value ? '' : i.value)} />
            ))}
          </div>
          <ReportTable minWidth={1080}>
            <thead className="bg-subtle text-[13px] text-ink-2">
              <tr>
                <th className="px-4 py-3 font-medium">{tr('Date')}</th>
                <th className="px-4 py-3 font-medium">{tr('Employee')}</th>
                <th className="px-4 py-3 font-medium">{tr('Status')}</th>
                <th className="px-4 py-3 font-medium">{tr('Punches')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Late')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Early')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Missing')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Worked')}</th>
              </tr>
            </thead>
            <tbody>
              {daily.isLoading && <LoadingRows cols={8} />}
              {!daily.isLoading && daily.data?.data.length === 0 && <EmptyRow cols={8} filtered={filtered} />}
              {daily.data?.data.map((r) => (
                <tr key={`${r.date}-${r.user.id}`} className="break-inside-avoid border-t border-line align-top hover:bg-subtle/50">
                  <td className="px-4 py-3 whitespace-nowrap text-ink-2">{fmt.dayShort(r.date)}</td>
                  <td className="px-4 py-3"><Person user={r.user} small /></td>
                  <td className="px-4 py-3">
                    <Chip tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Chip>
                    {r.leave && <div className="mt-1 text-xs text-muted">{tr(r.leave.name)}{r.leave.part !== 'full' ? ` · ${r.leave.part.toUpperCase()}` : ''}</div>}
                  </td>
                  <td className="px-4 py-3 text-[13px] text-ink-2 tabular-nums">
                    {r.punches.length ? r.punches.map((p, n) => (
                      <span key={n} className={cx('mr-2 inline-block whitespace-nowrap', p.status === 'late' || p.status === 'early' ? 'text-amber-600' : '')}>{p.type === 'in' ? tr('In') : tr('Out')} {p.time}</span>
                    )) : <span className="text-muted">—</span>}
                  </td>
                  <td className={cx('px-4 py-3 text-right tabular-nums', r.late_minutes ? 'text-amber-600' : 'text-muted')}>{r.late_minutes ? fmt.hm(r.late_minutes) : '—'}</td>
                  <td className={cx('px-4 py-3 text-right tabular-nums', r.early_minutes ? 'text-amber-600' : 'text-muted')}>{r.early_minutes ? fmt.hm(r.early_minutes) : '—'}</td>
                  <td className={cx('px-4 py-3 text-right tabular-nums', r.missing_punches ? 'text-amber-600' : 'text-muted')}>{r.missing_punches || '—'}</td>
                  <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{r.worked_minutes ? fmt.hm(r.worked_minutes) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </ReportTable>
          {daily.data && daily.data.meta.last_page > 1 && (
            <div className="flex items-center justify-between gap-3 px-4 pt-4 text-sm text-muted sm:px-6 print:hidden">
              <span>{tr('{n} rows · page {p} of {last}', { n: daily.data.meta.total, p: daily.data.meta.current_page, last: daily.data.meta.last_page })}</span>
              <div className="flex gap-2">
                <Button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} icon={<ChevronLeft className="size-4" />}>{tr('Previous')}</Button>
                <Button disabled={page >= daily.data.meta.last_page} onClick={() => setPage((p) => p + 1)} iconRight={<ChevronRight className="size-4" />}>{tr('Next')}</Button>
              </div>
            </div>
          )}
          {daily.data && daily.data.meta.last_page > 1 && <p className="hidden pt-3 text-xs text-muted print:block">{tr('Page {p} of {last}. Download Excel for every row.', { p: daily.data.meta.current_page, last: daily.data.meta.last_page })}</p>}
        </>
      )}
    </div>
  );
}

function ReportTable({ minWidth, children }: { minWidth: number; children: ReactNode }) {
  return (
    <Card className="mx-4 overflow-hidden sm:mx-6 print:mx-0 print:overflow-visible print:shadow-none">
      <div className="overflow-x-auto scrollbar-thin print:overflow-visible">
        <table className="w-full text-left text-sm print:min-w-0 print:text-[11px]" style={{ minWidth }}>{children}</table>
      </div>
    </Card>
  );
}

function Person({ user, small }: { user: PersonRef; small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="print:hidden"><Avatar name={user.name} size={small ? 28 : 34} /></span>
      <div className="min-w-0"><div className="truncate font-medium text-ink">{user.name}</div><div className="truncate text-xs text-muted">{user.employee_code}{user.department ? ` · ${user.department}` : ''}</div></div>
    </div>
  );
}

function IssueCard({ label, value, tone, active, onClick }: { label: string; value: number | undefined; tone?: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cx('rounded-2xl border bg-surface p-4 text-left shadow-card transition hover:border-muted/40 print:p-2 print:shadow-none', active ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-line')}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className={cx('mt-1.5 text-2xl font-semibold tabular-nums print:text-lg', value ? (tone ?? 'text-ink') : 'text-ink')}>{value ?? '—'}</div>
    </button>
  );
}

function LoadingRows({ cols }: { cols: number }) {
  return <>{[0, 1, 2, 3, 4].map((i) => <tr key={i}><td colSpan={cols} className="px-4 py-2"><Skeleton className="h-10" /></td></tr>)}</>;
}

function EmptyRow({ cols, filtered }: { cols: number; filtered: boolean }) {
  return <tr><td colSpan={cols} className="px-4 py-12 text-center text-muted">{filtered ? tr('Nothing matches these filters.') : tr('Nothing to show for this period.')}</td></tr>;
}
