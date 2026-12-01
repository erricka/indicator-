import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Paperclip, Plane, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Chip, Field, Input, Modal, Select, STATUS_TONE, Tabs, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt, iso } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { Balance, LeaveRequest, Paged } from '@/lib/types';

const PART: Record<LeaveRequest['part'], string> = { full: tr('Full day'), am: tr('Morning'), pm: tr('Afternoon'), time: tr('Hours') };
const STATUS: Record<LeaveRequest['status'], string> = { pending: tr('Pending'), approved: tr('Approved'), rejected: tr('Rejected'), cancelled: tr('Cancelled') };

/** The signed-in person's own leave requests, with a button to ask for more. */
export function MyLeaveCard({ balances }: { balances: Balance[] | undefined }) {
  const [asking, setAsking] = useState(false);
  const mine = useQuery({ queryKey: ['leave', 'mine'], queryFn: () => api<Paged<LeaveRequest>>('/leave/requests', { query: { scope: 'mine', per_page: 8 } }).then((r) => r.data) });
  const cancel = useAction((r: LeaveRequest) => api(`/leave/requests/${r.id}/cancel`, { method: 'POST' }), {
    success: tr('Request withdrawn.'),
    invalidate: [['leave'], ['balances'], ['my-grid'], ['my-monthly'], ['pending-counts']],
  });

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[15px] font-semibold text-ink">{tr('My leave requests')}</div>
        <Button size="sm" variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setAsking(true)}>{tr('Request leave')}</Button>
      </div>
      <ul className="mt-3 divide-y divide-line">
        {mine.data?.length === 0 && <li className="py-6 text-center text-sm text-muted">{tr('No leave requests yet.')}</li>}
        {mine.data?.map((r) => (
          <li key={r.id} className="flex items-start gap-3 py-3">
            <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: r.type.color ?? '#8b5cf6' }} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink">{tr(r.type.name)}</span>
                <Chip tone={STATUS_TONE[r.status]}>{STATUS[r.status]}</Chip>
              </div>
              <div className="mt-0.5 text-[13px] text-muted">
                {fmt.range(r.start_date, r.end_date)} · {r.part === 'time' ? `${r.start_time}–${r.end_time}` : PART[r.part]} · {tr('{n} days', { n: r.days })}
              </div>
              {r.status === 'pending' && r.approver && <div className="mt-0.5 text-[13px] text-muted">{tr('Waiting for {name}', { name: r.approver.name })}</div>}
              {r.response_note && <div className="mt-1 rounded-lg bg-subtle px-2.5 py-1.5 text-[13px] text-ink-2">“{r.response_note}”</div>}
            </div>
            {r.status === 'pending' && (
              <Button size="sm" variant="ghost" className="text-red-600" loading={cancel.isPending && cancel.variables?.id === r.id} onClick={() => cancel.mutate(r)}>{tr('Withdraw')}</Button>
            )}
          </li>
        ))}
      </ul>
      {asking && <LeaveRequestModal balances={balances ?? []} onClose={() => setAsking(false)} />}
    </Card>
  );
}

function LeaveRequestModal({ balances, onClose }: { balances: Balance[]; onClose: () => void }) {
  const today = iso(new Date());
  const [f, setF] = useState({ leave_type_id: String(balances[0]?.leave_type_id ?? ''), part: 'full' as LeaveRequest['part'], start_date: today, end_date: today, start_time: '13:00', end_time: '15:00', reason: '' });
  const [file, setFile] = useState<File | null>(null);
  const approver = useQuery({ queryKey: ['leave-approver'], queryFn: () => api<{ data: { name: string; position: string | null } | null }>('/leave/approver').then((r) => r.data) });
  const type = balances.find((b) => String(b.leave_type_id) === f.leave_type_id);
  const single = f.part !== 'full';
  const submit = useAction(() => {
    const body = { ...f, end_date: single ? f.start_date : f.end_date, ...(f.part === 'time' ? {} : { start_time: undefined, end_time: undefined }) };
    if (!file) return api('/leave/requests', { method: 'POST', body });
    const form = new FormData();
    Object.entries(body).forEach(([k, v]) => v !== undefined && form.append(k, String(v)));
    form.append('attachment', file);
    return api('/leave/requests', { method: 'POST', body: form });
  }, { success: tr('Leave requested. You will be notified when it is decided.'), invalidate: [['leave'], ['balances'], ['pending-counts']], onSuccess: onClose });
  const err = (k: string) => fieldError(submit.error, k);

  return (
    <Modal
      open
      onClose={onClose}
      title={tr('Request leave')}
      width={560}
      footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" icon={<Plane className="size-4" />} loading={submit.isPending} disabled={!f.leave_type_id || !f.reason.trim() || (type?.requires_attachment && !file)} onClick={() => submit.mutate(undefined)}>{tr('Send request')}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Leave type')} className="sm:col-span-2" error={err('leave_type_id')} hint={type ? tr('{n} days left this year', { n: type.remaining }) : undefined}>
          <Select value={f.leave_type_id} onChange={(e) => setF({ ...f, leave_type_id: e.target.value })}>
            {balances.map((b) => <option key={b.leave_type_id} value={b.leave_type_id}>{tr(b.name)}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Tabs<LeaveRequest['part']> value={f.part} onChange={(part) => setF({ ...f, part })} items={(['full', 'am', 'pm', 'time'] as const).map((p) => ({ value: p, label: PART[p] }))} />
        </div>
        <Field label={single ? tr('Date') : tr('From')} error={err('start_date')}>
          <Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: e.target.value > f.end_date ? e.target.value : f.end_date })} />
        </Field>
        {single ? (
          f.part === 'time' ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label={tr('From')} error={err('start_time')}><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
              <Field label={tr('To')} error={err('end_time')}><Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></Field>
            </div>
          ) : <div />
        ) : (
          <Field label={tr('To')} error={err('end_date')}>
            <Input type="date" value={f.end_date} min={f.start_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} />
          </Field>
        )}
        <Field label={tr('Reason')} className="sm:col-span-2" error={err('reason')}>
          <Textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr('e.g. Family event in Siem Reap')} />
        </Field>
        <Field label={type?.requires_attachment ? tr('Document (required)') : tr('Document (optional)')} className="sm:col-span-2" error={err('attachment')} hint={tr('Photo or PDF, up to 8 MB.')}>
          <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong px-3 text-sm text-ink-2 hover:bg-subtle">
            <Paperclip className="size-4 text-muted" />
            <span className="truncate">{file ? file.name : tr('Choose a file')}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </Field>
        {approver.data && (
          <div className="flex items-center gap-2 rounded-xl bg-subtle px-3 py-2.5 text-[13px] text-ink-2 sm:col-span-2">
            <UserCheck className="size-4 text-brand-500" />
            {tr('Your request goes to {name}', { name: approver.data.name })}{approver.data.position ? ` · ${approver.data.position}` : ''}
          </div>
        )}
      </div>
    </Modal>
  );
}
