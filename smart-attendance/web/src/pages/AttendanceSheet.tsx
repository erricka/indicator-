import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { LogoMark } from '@/components/Logo';
import { Button, Card, cx, Select, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt, monthKey, parse } from '@/lib/format';
import { useDepartments } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { MonthlyRow, PersonRef } from '@/lib/types';

type Code = 'N' | 'L' | 'LP' | 'E' | 'EP' | 'F' | 'FP' | 'H' | 'LV';
type SheetRow = { date: string; session: string; in: string | null; out: string | null; late: Code | null; early: Code | null; absent: boolean; reason: string | null };
type Sheet = {
  user: PersonRef & { position: string | null };
  month: string;
  rows: SheetRow[];
  tally: Record<'L' | 'LP' | 'E' | 'EP' | 'F' | 'FP', number>;
  working_days: number;
  expected_punches: number;
  score: number | null;
  leave_by_type: { code: string; name: string; days: number }[];
};

const LABEL: Record<Code, string> = {
  N: tr('Normal'), L: tr('Late'), LP: tr('Late (P)'), E: tr('Early'), EP: tr('Early (P)'),
  F: tr('Forget'), FP: tr('Forget (P)'), H: tr('Holiday'), LV: tr('Leave'),
};

/**
 * The monthly attendance sheet HR prints and has signed: a row per session,
 * late / early / forgot tallies, the score, and line-manager and employee sign-off.
 */
export function AttendanceSheetPage() {
  const { can, me } = useAuth();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') ?? monthKey(new Date());
  const user = params.get('user') ?? '';
  const department = params.get('department') ?? '';
  const wide = can('reports.all', 'reports.department');
  const departments = useDepartments();
  const set = (next: Record<string, string>) => setParams((p) => {
    const q = new URLSearchParams(p);
    Object.entries(next).forEach(([k, v]) => (v ? q.set(k, v) : q.delete(k)));
    return q;
  }, { replace: true });
  const moveMonth = (n: number) => { const d = parse(`${month}-01`); set({ month: monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1)) }); };

  // People in scope for the picker (the monthly report is already limited to who the caller may see).
  const people = useQuery({
    queryKey: ['monthly', month, { department_id: department }],
    queryFn: () => api<{ data: MonthlyRow[] }>('/reports/monthly', { query: { month, department_id: department } }).then((r) => r.data.map((x) => x.user)),
    enabled: wide,
  });
  const ready = !wide || user !== '' || department !== '';
  const sheets = useQuery({
    queryKey: ['sheets', month, user, department],
    queryFn: () => api<{ data: Sheet[] }>('/reports/sheets', { query: { month, user_id: user, department_id: user ? '' : department } }).then((r) => r.data),
    enabled: ready,
  });
  const company = me?.type === 'tenant' ? me.tenant.name : '';

  return (
    <div className="pb-10 print:pb-0">
      <div className="flex flex-wrap items-center gap-3 px-4 py-5 sm:px-6 print:hidden">
        <Link to="/reports" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" /> {tr('Reports')}</Link>
        <h1 className="text-xl font-semibold text-ink">{tr('Attendance sheet')}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-card">
            <button onClick={() => moveMonth(-1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></button>
            <div className="min-w-36 text-center text-sm font-semibold text-ink">{fmt.month(month)}</div>
            <button onClick={() => moveMonth(1)} className="rounded-lg p-1.5 hover:bg-subtle" aria-label={tr('Next month')}><ChevronRight className="size-4" /></button>
          </div>
          {wide && (
            <Select value={department} onChange={(e) => set({ department: e.target.value, user: '' })} className="w-48" aria-label={tr('Department')}>
              <option value="">{tr('All departments')}</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          {wide && (
            <Select value={user} onChange={(e) => set({ user: e.target.value })} className="w-56" aria-label={tr('Employee')}>
              <option value="">{department ? tr('Everyone in this department') : tr('Choose an employee')}</option>
              {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.employee_code ? ` · ${p.employee_code}` : ''}</option>)}
            </Select>
          )}
          <Button variant="primary" icon={<Printer className="size-4" />} disabled={!sheets.data?.length} onClick={() => window.print()}>{tr('Print / PDF')}</Button>
        </div>
      </div>

      {!ready && <Card className="mx-4 p-10 text-center text-muted sm:mx-6">{tr('Choose an employee, or a department to print everyone in it.')}</Card>}
      {ready && sheets.isLoading && <div className="mx-4 space-y-2 sm:mx-6">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>}
      {sheets.data?.length === 0 && <Card className="mx-4 p-10 text-center text-muted sm:mx-6">{tr('Nothing to show for this period.')}</Card>}
      {sheets.data?.map((s, i) => <SheetView key={s.user.id} sheet={s} company={company} first={i === 0} />)}
    </div>
  );
}

function SheetView({ sheet, company, first }: { sheet: Sheet; company: string; first: boolean }) {
  const t = sheet.tally;
  const lateEarly = t.L + t.E;
  const forgot = t.F;
  const annual = sheet.leave_by_type.find((l) => l.code === 'annual')?.days ?? 0;
  const otherLeave = sheet.leave_by_type.filter((l) => l.code !== 'annual');
  const cell = 'border border-neutral-300 px-2 py-1';
  const code = (c: Code | null) => c && <span className={cx(c !== 'N' && 'font-bold', (c === 'L' || c === 'E' || c === 'F') && 'text-red-700 print:text-black')}>{LABEL[c]}</span>;

  return (
    <section className={cx('mx-4 mb-8 bg-white [-webkit-print-color-adjust:exact] [print-color-adjust:exact] p-6 text-[13px] text-neutral-900 shadow-card sm:mx-6 print:m-0 print:p-0 print:text-[10.5px] print:shadow-none', !first && 'print:break-before-page')}>
      <header className="mb-3 flex items-center gap-4 bg-neutral-200 px-4 py-3">
        <div className="flex w-48 items-center gap-2"><LogoMark size={36} /><span className="text-xs font-semibold leading-tight">{company}</span></div>
        <div className="flex-1 text-center">
          <div className="text-base">{tr('Attendance Report')}: <b>{sheet.user.name}</b></div>
          <div>{tr('On {month}', { month: fmt.month(sheet.month) })}</div>
        </div>
        <div className="w-48 text-right text-xs">{sheet.user.employee_code}{sheet.user.department ? <><br />{sheet.user.department}</> : null}</div>
      </header>

      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-neutral-800 text-left text-white">
            {['#', tr('ID'), tr('Employee Name'), tr('Time Table'), tr('Date'), tr('Clock In'), tr('Clock Out'), tr('Late'), tr('Early'), tr('Absent'), tr('Reason')].map((h) => (
              <th key={h} className="border border-neutral-700 px-2 py-1 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((r, n) => (
            <tr key={`${r.date}-${r.session}`} className="break-inside-avoid">
              <td className={cx(cell, 'text-center')}>{n + 1}</td>
              <td className={cell}>{sheet.user.employee_code}</td>
              <td className={cell}>{sheet.user.name}</td>
              <td className={cell}>{r.session}</td>
              <td className={cx(cell, 'whitespace-nowrap tabular-nums')}>{r.date}</td>
              <td className={cx(cell, 'tabular-nums')}>{r.in}</td>
              <td className={cx(cell, 'tabular-nums')}>{r.out}</td>
              <td className={cell}>{code(r.late)}</td>
              <td className={cell}>{code(r.early)}</td>
              <td className={cell}>{r.absent || r.late === 'H' ? 'True' : ''}</td>
              <td className={cx(cell, 'max-w-48')}>{r.reason}</td>
            </tr>
          ))}
          {sheet.rows.length === 0 && <tr><td colSpan={11} className={cx(cell, 'py-6 text-center text-neutral-500')}>{tr('Nothing to show for this period.')}</td></tr>}
          <tr className="break-inside-avoid">
            <td colSpan={7} className={cx(cell, 'text-[11px]')}>
              <b>{tr('Note')}:</b> <b>L</b>:{tr('Late')}, <b>LP</b>:{tr('Late')} {tr('Have Permission')} <b>E</b>:{tr('Early')}, <b>EP</b>:{tr('Early')} {tr('Have Permission')} <b>F</b>:{tr('Forget')}, <b>FP</b>:{tr('Forget')} {tr('Have Permission')}
            </td>
            <td className={cx(cell, 'whitespace-nowrap font-semibold')}>L:{t.L} LP:{t.LP}</td>
            <td className={cx(cell, 'whitespace-nowrap font-semibold')}>E:{t.E} EP:{t.EP}</td>
            <td className={cx(cell, 'whitespace-nowrap font-semibold')} colSpan={2}>F:{forgot} FP:{t.FP}</td>
          </tr>
          <tr className="break-inside-avoid">
            <td colSpan={7} className={cx(cell, 'font-bold')}>{tr('Total Score')} <span className="font-normal text-neutral-500">({tr('{n} working days', { n: sheet.working_days })})</span></td>
            <td colSpan={2} className={cx(cell, 'font-bold')}>{sheet.score === null ? '—' : `${(sheet.score * 100).toFixed(1)}%`}</td>
            <td className={cell} colSpan={2} />
          </tr>
        </tbody>
      </table>

      <div className="break-inside-avoid border-x border-b border-neutral-300">
        <div className="px-3 pt-3">{tr('Measuring attendance in')} …./…../……….</div>
        <div className="grid grid-cols-3 gap-4 px-3 py-4 font-bold">
          <div>1. {tr('Late/Leave Early')}: {lateEarly} {tr('time')}</div>
          <div>2. {tr('Forgot Finger Print')}: {forgot} {tr('Time')}</div>
          <div>3. {tr('Request Annually Leave')}: {annual} {tr('Day')}{otherLeave.map((l) => <span key={l.code} className="block font-normal">{l.name}: {l.days} {tr('Day')}</span>)}</div>
        </div>
        <SignOff title="យោបល់អ្នកគ្រប់គ្រងផ្ទាល់ Line Manager" />
        <SignOff title="យោបល់បុគ្គលិកផ្ទាល់ខ្លួន Employee" />
      </div>
    </section>
  );
}

function SignOff({ title }: { title: string }) {
  return (
    <div className="break-inside-avoid">
      <div className="bg-neutral-200 px-3 py-2">{title}</div>
      <div className="h-20" />
      <div className="grid grid-cols-2 border-t border-neutral-300 px-3 py-2">
        <div>ហត្ថលេខា និងឈ្មោះ :</div>
        <div>កាលបរិច្ឆេទ :</div>
      </div>
    </div>
  );
}
