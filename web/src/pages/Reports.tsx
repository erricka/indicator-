import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, ChevronLeft, ChevronRight, FileSpreadsheet, Info, Sheet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Avatar, Button, Card, cx, PageHeader, Select, Skeleton, useToast } from '@/components/ui';
import { api, download } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt, monthKey, parse } from '@/lib/format';
import { useDepartments } from '@/lib/hooks';
import type { MonthlyRow } from '@/lib/types';
import { tr } from '@/lib/i18n';

type SortKey = 'name' | 'present_days' | 'absent_days' | 'late_count' | 'leave_days' | 'worked_minutes' | 'attendance_rate';

export function ReportsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [department, setDepartment] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [busy, setBusy] = useState<string | null>(null);
  const departments = useDepartments();
  const report = useQuery({ queryKey: ['monthly', month, department], queryFn: () => api<{ data: MonthlyRow[] }>('/reports/monthly', { query: { month, department_id: department } }).then((r) => r.data) });
  const shift = (n: number) => { const d = parse(`${month}-01`); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };

  const rows = useMemo(() => {
    const data = [...(report.data ?? [])];
    return data.sort((a, b) => {
      const va = sort.key === 'name' ? a.user.name : (a[sort.key] ?? -1);
      const vb = sort.key === 'name' ? b.user.name : (b[sort.key] ?? -1);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [report.data, sort]);
  const totals = useMemo(() => {
    const d = report.data ?? [];
    const rated = d.filter((r) => r.attendance_rate !== null);
    return {
      rate: rated.length ? rated.reduce((a, r) => a + (r.attendance_rate ?? 0), 0) / rated.length : null,
      late: d.reduce((a, r) => a + r.late_count, 0),
      absent: d.reduce((a, r) => a + r.absent_days, 0),
      leave: d.reduce((a, r) => a + r.leave_days, 0),
      overtime: d.reduce((a, r) => a + r.overtime_minutes, 0),
      working: d[0]?.scheduled_days ?? 0,
    };
  }, [report.data]);

  const exportCsv = async (type: 'monthly' | 'daily') => {
    setBusy(type);
    try {
      await download('/reports/export', { type, month, department_id: department }, `${type}.csv`);
    } catch {
      toast('error', 'Export failed.');
    } finally {
      setBusy(null);
    }
  };
  const th = (key: SortKey, label: string, right = true) => (
    <th className={cx('px-4 py-3 font-medium', right && 'text-right')}>
      <button onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'name' ? 1 : -1 }))} className={cx('inline-flex items-center gap-1 hover:text-ink', sort.key === key && 'text-ink')}>
        {label} <ArrowDownUp className="size-3 opacity-60" />
      </button>
    </th>
  );

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Reports')}
        subtitle={tr('Monthly attendance per person. Weekends, public holidays, approved leave and rostered days off are never counted as absent.')}
        actions={
          <>
            <Button icon={<Sheet className="size-4" />} loading={busy === 'daily'} onClick={() => exportCsv('daily')}>{tr('Daily timesheet')}</Button>
            <Button variant="primary" icon={<FileSpreadsheet className="size-4" />} loading={busy === 'monthly'} onClick={() => exportCsv('monthly')}>{tr('Export summary')}</Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-card">
          <button onClick={() => shift(-1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></button>
          <div className="min-w-36 text-center text-sm font-semibold text-ink">{fmt.month(month)}</div>
          <button onClick={() => shift(1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Next month')}><ChevronRight className="size-4" /></button>
        </div>
        {can('reports.all', 'reports.department') && (
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-52">
            <option value="">{tr('All departments')}</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        )}
        <span className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-muted"><Info className="size-4" /> {tr('{n} working days this month', { n: totals.working })}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:px-6 lg:grid-cols-5">
        {[
          [tr('Attendance rate'), totals.rate === null ? '—' : `${Math.round(totals.rate * 100)}%`],
          [tr('Late arrivals'), totals.late],
          [tr('Absent days'), totals.absent],
          [tr('Leave days'), Math.round(totals.leave * 10) / 10],
          [tr('Approved overtime'), fmt.hours(totals.overtime)],
        ].map(([l, v]) => (
          <Card key={l as string} className="p-4"><div className="text-[13px] text-muted">{l}</div><div className="mt-1.5 text-2xl font-semibold text-ink tabular-nums">{v}</div></Card>
        ))}
      </div>
      <Card className="mx-4 overflow-hidden sm:mx-6">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[1000px] text-left text-sm">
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
              {report.isLoading && [0, 1, 2, 3, 4].map((i) => <tr key={i}><td colSpan={10} className="px-4 py-2"><Skeleton className="h-10" /></td></tr>)}
              {rows.map((r) => (
                <tr key={r.user.id} className="border-t border-line hover:bg-subtle/50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={r.user.name} size={34} />
                      <div className="min-w-0"><div className="truncate font-medium text-ink">{r.user.name}</div><div className="truncate text-xs text-muted">{r.user.employee_code} · {r.user.department}</div></div>
                    </div>
                  </td>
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
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-subtle"><div className={cx('h-full rounded-full', r.attendance_rate >= 0.95 ? 'bg-emerald-500' : r.attendance_rate >= 0.8 ? 'bg-amber-400' : 'bg-red-400')} style={{ width: `${r.attendance_rate * 100}%` }} /></div>
                        <span className="w-10 font-semibold text-ink tabular-nums">{Math.round(r.attendance_rate * 100)}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
