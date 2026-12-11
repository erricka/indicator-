import { useQuery } from '@tanstack/react-query';
import { History, Pencil } from 'lucide-react';
import { useState } from 'react';
import { LeaveHistoryDrawer } from '@/components/LeaveHistory';
import { RequestsBoard } from '@/components/Requests';
import { Avatar, Button, Card, Chip, Empty, Field, Input, Modal, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import type { Balance, Employee, LeaveRequest } from '@/lib/types';
import { tr } from '@/lib/i18n';

const PART: Record<LeaveRequest['part'], string> = { full: tr('Full day'), am: tr('Morning'), pm: tr('Afternoon'), time: tr('Hours') };

export function LeavePage() {
  return (
    <div className="pb-10">
      <PageHeader title={tr('Leave')} subtitle={tr('Approve time off and keep an eye on every balance. Balances renew automatically each year.')} />
      <RequestsBoard<LeaveRequest>
        endpoint="/leave/requests"
        queryKey="leave"
        noun="leave"
        summary={(r) => (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold"><span className="size-2 rounded-full" style={{ background: r.type.color ?? '#8b5cf6' }} />{tr(r.type.name)}</span>
            <span>· {fmt.range(r.start_date, r.end_date)}</span>
            {r.part !== 'full' && <Chip tone="purple">{r.part === 'time' ? `${r.start_time}–${r.end_time}` : tr(PART[r.part])}</Chip>}
            <span className="text-muted">· {fmt.days(r.days)}</span>
          </span>
        )}
        detail={(r) => [
          [tr('Type'), r.type.name],
          [tr('Dates'), fmt.range(r.start_date, r.end_date)],
          [tr('Part of day'), r.part === 'time' ? `${r.start_time} – ${r.end_time}` : PART[r.part]],
          [tr('Working days'), fmt.days(r.days)],
        ]}
        extraTabs={[{ value: 'balances', label: tr('Balances'), render: () => <Balances /> }]}
      />
    </div>
  );
}

function Balances() {
  const { can } = useAuth();
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });
  const [userId, setUserId] = useState<string>('');
  const id = userId || String(people.data?.[0]?.id ?? '');
  const balances = useQuery({ queryKey: ['balances', id], enabled: !!id, queryFn: () => api<{ data: Balance[] }>('/leave/balances', { query: { user_id: id } }).then((r) => r.data) });
  const [edit, setEdit] = useState<Balance | null>(null);
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState<Balance | null>(null);
  const save = useAction(() => api(`/leave/balances/${edit!.balance_id}`, { method: 'PATCH', body: { entitled_days: Number(days), reason } }), {
    success: tr('Entitlement updated.'), invalidate: [['balances'], ['leave-history']], onSuccess: () => setEdit(null),
  });
  const person = people.data?.find((p) => String(p.id) === id);

  return (
    <div className="grid gap-4 px-4 sm:px-6 lg:grid-cols-[320px_1fr]">
      <Card className="p-5">
        <Field label={tr('Employee')}>
          <Select value={id} onChange={(e) => setUserId(e.target.value)}>
            {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.employee_code}</option>)}
          </Select>
        </Field>
        {person && (
          <div className="mt-5 flex items-center gap-3">
            <Avatar name={person.name} size={48} />
            <div>
              <div className="font-semibold text-ink">{person.name}</div>
              <div className="text-[13px] text-muted">{person.position} · joined {person.hire_date ? fmt.day(person.hire_date) + ' ' + person.hire_date.slice(0, 4) : '—'}</div>
            </div>
          </div>
        )}
        <p className="mt-5 text-[13px] leading-relaxed text-muted">{tr('Each year a new balance is opened for every leave type. Every change (yearly days, leave taken or given back, adjustments) is kept in the history.')}</p>
      </Card>
      <Card className="overflow-hidden">
        {balances.data?.length === 0 && <Empty title={tr('No leave types')} body={tr('Add leave types in Settings.')} />}
        <div className="grid gap-px bg-line sm:grid-cols-2">
          {balances.data?.map((b) => {
            const pct = b.entitled > 0 ? Math.min(100, ((b.used + b.pending) / b.entitled) * 100) : 0;
            return (
              <div key={b.leave_type_id} className="bg-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[15px] font-semibold text-ink"><span className="size-2.5 rounded-full" style={{ background: b.color ?? '#8b5cf6' }} />{tr(b.name)}</div>
                    <div className="mt-0.5 text-xs text-muted">{fmt.day(b.period_start)} {b.period_start.slice(0, 4)} – {fmt.day(b.period_end)} {b.period_end.slice(0, 4)} · {b.is_paid ? tr('Paid') : tr('Unpaid')}</div>
                  </div>
                  <div className="flex gap-1">
                    <button className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label={tr('History of {name}', { name: tr(b.name) })} title={tr('History')} onClick={() => setHistory(b)}>
                      <History className="size-4" />
                    </button>
                    {can('leave.manage') && (
                      <button className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label={tr('Edit {name} entitlement', { name: tr(b.name) })} onClick={() => (setEdit(b), setDays(String(b.entitled)), setReason(''))}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-4 flex items-end gap-2">
                  <span className="text-3xl font-semibold text-ink tabular-nums">{b.remaining}</span>
                  <span className="pb-1 text-sm text-muted">{tr('of {n} days left', { n: b.entitled })}</span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: b.color ?? '#8b5cf6' }} />
                </div>
                <div className="mt-2 flex gap-4 text-xs text-muted">
                  <span>{tr('Used')} <b className="text-ink">{b.used}</b></span>
                  <span>{tr('Pending')} <b className="text-ink">{b.pending}</b></span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Adjust ${edit?.name ?? ''}`} description={`${person?.name} · this period only`} footer={<><Button onClick={() => setEdit(null)}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} disabled={!reason.trim()} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
        <div className="space-y-4">
          <Field label={tr('Entitled days')} hint={tr('Used days are kept; the remaining balance updates right away.')}>
            <Input type="number" step="0.5" min="0" value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
          <Field label={tr('Reason')} hint={tr('Kept in the leave history and the audit log.')} error={fieldError(save.error, 'reason')}>
            <Input value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} placeholder={tr('e.g. 2 days carried over from last year')} />
          </Field>
        </div>
      </Modal>
      <LeaveHistoryDrawer balanceId={history?.balance_id ?? null} title={history ? `${person?.name ?? ''} · ${tr(history.name)}` : ''} onClose={() => setHistory(null)} />
    </div>
  );
}
