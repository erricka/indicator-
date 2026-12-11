import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Check, Clock3, Fingerprint, Paperclip, Plane, Send, UserCheck, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, Card, Chip, cx, Field, Input, Modal, Select, STATUS_TONE, Tabs, Textarea } from '@/components/ui';
import { api, DIRECT_FILES, uploadFile } from '@/lib/api';
import { fmt, iso } from '@/lib/format';
import { fieldError, useAction, useTimetables } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { Balance, Colleague, Correction, CorrectionType, LeaveRequest, Overtime, Paged, RequestStatus } from '@/lib/types';

/** What the person is asking for; a day picked on the calendar pre-fills the form. */
export type Ask = { kind: Kind; date?: string } | null;
type Kind = 'leave' | 'missed' | 'overtime';

const PART: Record<LeaveRequest['part'], string> = { full: tr('Full day'), am: tr('Morning'), pm: tr('Afternoon'), time: tr('Hours') };
const STATUS: Record<RequestStatus, string> = { pending: tr('Pending'), approved: tr('Approved'), rejected: tr('Rejected'), cancelled: tr('Cancelled') };
const NEW: Record<Kind, string> = { leave: tr('Request leave'), missed: tr('Fix a missed punch'), overtime: tr('Request overtime') };
const ENDPOINT: Record<Kind, string> = { leave: '/leave/requests', missed: '/corrections', overtime: '/overtime' };
const KEY: Record<Kind, string> = { leave: 'leave', missed: 'corrections', overtime: 'overtime' };
const AFTER = (k: Kind) => [[KEY[k]], ['balances'], ['my-grid'], ['my-monthly'], ['pending-counts']];
const hm = (m: number) => fmt.hours(m);

type Row = { id: number; status: RequestStatus; approver: { name: string } | null; response_note: string | null; waiting_for?: 'substitute' | 'head' | 'hr' | null; head_approval?: { name: string | null } | null; substitute?: LeaveRequest['substitute'] };

/** The signed-in person's own leave, missed-punch and overtime requests. */
export function MyRequestsCard({ onAsk }: { onAsk: (a: Ask) => void }) {
  const [kind, setKind] = useState<Kind>('leave');
  const mine = <T,>(k: Kind) => ({ queryKey: [KEY[k], 'mine'], queryFn: () => api<Paged<T>>(ENDPOINT[k], { query: { scope: 'mine', per_page: 8 } }).then((r) => r.data) });
  const leave = useQuery(mine<LeaveRequest>('leave'));
  const missed = useQuery(mine<Correction>('missed'));
  const overtime = useQuery(mine<Overtime>('overtime'));
  const pending = (rows: Row[] | undefined) => rows?.filter((r) => r.status === 'pending').length ?? 0;
  const withdraw = useAction((v: { kind: Kind; id: number }) => api(`${ENDPOINT[v.kind]}/${v.id}/cancel`, { method: 'POST' }), {
    success: tr('Request withdrawn.'),
    invalidate: [['leave'], ['corrections'], ['overtime'], ['balances'], ['pending-counts']],
  });
  // Leave waiting on its substitute: choose someone else, or send it on without one.
  const [changing, setChanging] = useState<Row | null>(null);
  const resubmit = useAction((v: { id: number; substitute: number | null }) => api(`/leave/requests/${v.id}/substitute`, { method: 'POST', body: { substitute_id: v.substitute } }), {
    success: tr('Request updated.'),
    invalidate: [['leave'], ['pending-counts']],
    onSuccess: () => setChanging(null),
  });

  const item = (r: Row, k: Kind, title: ReactNode, line: ReactNode, color?: string | null) => (
    <li key={r.id} className="flex items-start gap-3 py-3">
      <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: color ?? (k === 'missed' ? '#f59e0b' : '#3b82f6') }} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-ink">{title}</span><Chip tone={STATUS_TONE[r.status]}>{STATUS[r.status]}</Chip></div>
        <div className="mt-0.5 text-[13px] text-muted">{line}</div>
        {r.status === 'pending' && r.waiting_for === 'substitute' && r.substitute
          ? (
            <div className="mt-1">
              <div className={cx('text-[13px]', r.substitute.status === 'declined' ? 'text-red-600' : 'text-muted')}>
                {r.substitute.status === 'declined' ? tr('{name} cannot cover', { name: r.substitute.name ?? '' }) : tr('Waiting for {name} to accept covering', { name: r.substitute.name ?? '' })}
                {r.substitute.note ? `: “${r.substitute.note}”` : ''}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Button size="sm" icon={<Users className="size-3.5" />} onClick={() => setChanging(r)}>{r.substitute.status === 'declined' ? tr('Choose someone else') : tr('Change substitute')}</Button>
                <Button size="sm" icon={<Send className="size-3.5" />} loading={resubmit.isPending && resubmit.variables?.id === r.id && resubmit.variables.substitute === null} onClick={() => resubmit.mutate({ id: r.id, substitute: null })}>{tr('Send without a substitute')}</Button>
              </div>
            </div>
          )
          : r.status === 'pending' && r.waiting_for === 'hr'
            ? <div className="mt-0.5 text-[13px] text-muted">{r.head_approval?.name ? tr('Approved by {name} · waiting for HR', { name: r.head_approval.name }) : tr('Waiting for HR approval')}</div>
            : r.status === 'pending' && r.approver && <div className="mt-0.5 text-[13px] text-muted">{tr('Waiting for {name}', { name: r.approver.name })}</div>}
        {r.status !== 'pending' && r.substitute?.status === 'accepted' && <div className="mt-0.5 text-[13px] text-muted">{tr('Covered by {name}', { name: r.substitute.name ?? '' })}</div>}
        {r.response_note && <div className="mt-1 rounded-lg bg-subtle px-2.5 py-1.5 text-[13px] text-ink-2">“{r.response_note}”</div>}
      </div>
      {r.status === 'pending' && (
        <Button size="sm" variant="ghost" className="text-red-600" loading={withdraw.isPending && withdraw.variables?.id === r.id && withdraw.variables.kind === k} onClick={() => withdraw.mutate({ kind: k, id: r.id })}>{tr('Withdraw')}</Button>
      )}
    </li>
  );
  const rows = {
    leave: leave.data?.map((r) => item(r, 'leave', tr(r.type.name), <>{fmt.range(r.start_date, r.end_date)} · {r.part === 'time' ? `${r.start_time}–${r.end_time}` : PART[r.part]} · {tr('{n} days', { n: r.days })}</>, r.type.color)),
    missed: missed.data?.map((r) => item(r, 'missed', r.punch_type === 'in' ? tr('Missed clock in') : tr('Missed clock out'), <>{fmt.dayShort(r.work_date)}{r.session ? ` · ${tr(r.session)}` : ''} · {r.requested_time}{r.type ? ` · ${tr(r.type.name)}` : ''}</>)),
    overtime: overtime.data?.map((r) => item(r, 'overtime', tr('Overtime'), <>{fmt.dayShort(r.work_date)} · {r.start_time}–{r.end_time} · {hm(r.minutes)}</>)),
  }[kind];

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[15px] font-semibold text-ink">{tr('My requests')}</div>
        <Button size="sm" variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => onAsk({ kind })}>{NEW[kind]}</Button>
      </div>
      {/* Three equal parts, so all fit the narrow side column. */}
      <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-line bg-subtle p-1" role="tablist">
        {([['leave', tr('Leave'), leave.data], ['missed', tr('Missed punch'), missed.data], ['overtime', tr('Overtime'), overtime.data]] as const).map(([k, label, data]) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
            className={cx('flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-1.5 py-1 text-center text-[12.5px] leading-tight font-semibold transition', kind === k ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted hover:text-ink')}>
            {label}
            {pending(data as Row[] | undefined) > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-amber-100 px-1 text-[10px] text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">{pending(data as Row[] | undefined)}</span>}
          </button>
        ))}
      </div>
      <ul className="mt-1 divide-y divide-line">
        {rows?.length === 0 && <li className="py-6 text-center text-sm text-muted">{tr('No requests yet.')}</li>}
        {rows}
      </ul>
      {changing && <ChangeSubstitute row={changing} busy={resubmit.isPending} onSave={(id) => resubmit.mutate({ id: changing.id, substitute: id })} onClose={() => setChanging(null)} />}
    </Card>
  );
}

function ChangeSubstitute({ row, busy, onSave, onClose }: { row: Row; busy: boolean; onSave: (id: number | null) => void; onClose: () => void }) {
  const [pick, setPick] = useState(row.substitute?.status === 'declined' ? '' : String(row.substitute?.id ?? ''));
  return (
    <Modal open onClose={onClose} title={tr('Substitute')} width={460}
      footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={busy} onClick={() => onSave(pick ? Number(pick) : null)}>{pick ? tr('Ask them') : tr('Send without a substitute')}</Button></>}>
      <SubstituteSelect value={pick} onChange={setPick} />
    </Modal>
  );
}

/** Colleagues who can cover, people from the same unit first. */
function SubstituteSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const people = useQuery({ queryKey: ['leave-substitutes'], staleTime: 5 * 60_000, queryFn: () => api<{ data: Colleague[] }>('/leave/substitutes').then((r) => r.data) });
  const label = (c: Colleague) => `${c.name}${c.position ? ` · ${c.position}` : ''}`;
  const same = people.data?.filter((c) => c.same_unit) ?? [];
  const others = people.data?.filter((c) => !c.same_unit) ?? [];
  const picked = people.data?.find((c) => String(c.id) === value);
  return (
    <Field label={tr('Substitute (optional)')} className={className}
      hint={picked ? tr('{name} is asked to accept first. Then your request goes for approval.', { name: picked.name }) : tr('The colleague who covers your work while you are away.')}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{tr('No substitute')}</option>
        {same.length > 0 && <optgroup label={tr('My unit')}>{same.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}</optgroup>}
        {others.length > 0 && <optgroup label={tr('Everyone else')}>{others.map((c) => <option key={c.id} value={c.id}>{label(c)}{c.department ? ` (${c.department})` : ''}</option>)}</optgroup>}
      </Select>
    </Field>
  );
}

/** Colleagues who asked me to cover their leave: accept, or decline with a reason. */
export function CoverRequestsCard() {
  const asks = useQuery({
    queryKey: ['leave', 'cover'],
    queryFn: () => api<Paged<LeaveRequest>>('/leave/requests', { query: { scope: 'cover', status: 'pending', per_page: 20 } })
      .then((r) => r.data.filter((x) => x.waiting_for === 'substitute' && x.substitute?.status === 'pending')),
  });
  const [declining, setDeclining] = useState<LeaveRequest | null>(null);
  const [note, setNote] = useState('');
  const answer = useAction((v: { id: number; accept: boolean; note?: string }) => api(`/leave/requests/${v.id}/cover/${v.accept ? 'accept' : 'decline'}`, { method: 'POST', body: { note: v.note || undefined } }), {
    success: tr('Thanks, your answer was sent.'),
    invalidate: [['leave'], ['notifications']],
    onSuccess: () => setDeclining(null),
  });
  if (!asks.data?.length) return null;
  return (
    <Card className="border-brand-200 p-5 dark:border-brand-500/40">
      <div className="text-[15px] font-semibold text-ink">{tr('Asked to cover for a colleague')}</div>
      <ul className="mt-2 divide-y divide-line">
        {asks.data.map((r) => (
          <li key={r.id} className="py-3">
            <div className="text-sm font-medium text-ink">{tr('{name} asked you to cover', { name: r.user?.name ?? '' })}</div>
            <div className="mt-0.5 text-[13px] text-muted">{tr(r.type.name)} · {fmt.range(r.start_date, r.end_date)} · {tr('{n} days', { n: r.days })}</div>
            {r.reason && <div className="mt-0.5 text-[13px] text-muted">“{r.reason}”</div>}
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} loading={answer.isPending && answer.variables?.id === r.id && answer.variables.accept} onClick={() => answer.mutate({ id: r.id, accept: true })}>{tr('Accept')}</Button>
              <Button size="sm" onClick={() => (setNote(''), setDeclining(r))}>{tr('Decline')}</Button>
            </div>
          </li>
        ))}
      </ul>
      {declining && (
        <Modal open onClose={() => setDeclining(null)} title={tr('Decline covering')} width={460}
          footer={<><Button onClick={() => setDeclining(null)}>{tr('Cancel')}</Button><Button variant="danger" loading={answer.isPending} onClick={() => answer.mutate({ id: declining.id, accept: false, note: note.trim() })}>{tr('Decline')}</Button></>}>
          <p className="mb-3 text-sm text-ink-2">{tr('{name} will be told, and can choose someone else.', { name: declining.user?.name ?? '' })}</p>
          <Field label={tr('Reason (optional)')}><Textarea rows={3} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Modal>
      )}
    </Card>
  );
}

export function RequestModal({ ask, balances, onClose }: { ask: NonNullable<Ask>; balances: Balance[]; onClose: () => void }) {
  if (ask.kind === 'leave') return <LeaveForm date={ask.date} balances={balances} onClose={onClose} />;
  if (ask.kind === 'missed') return <MissedForm date={ask.date} onClose={onClose} />;
  return <OvertimeForm date={ask.date} onClose={onClose} />;
}

/** Sends JSON; an attached file is uploaded straight to storage first and sent as its key. */
async function send(path: string, body: Record<string, unknown>, file: File | null, fileField: 'attachment' | 'photo') {
  if (!file) return api(path, { method: 'POST', body });
  if (DIRECT_FILES) {
    const key = await uploadFile(fileField === 'attachment' ? 'leave_attachment' : 'correction_attachment', file, file.name);
    return api(path, { method: 'POST', body: { ...body, [`${fileField}_key`]: key } });
  }
  const form = new FormData();
  Object.entries(body).forEach(([k, v]) => v !== undefined && v !== null && form.append(k, String(v)));
  form.append(fileField, file);
  return api(path, { method: 'POST', body: form });
}

function Approver() {
  const approver = useQuery({ queryKey: ['leave-approver'], queryFn: () => api<{ data: { name: string; position: string | null } | null; route?: string }>('/leave/approver') });
  const head = approver.data?.data;
  const route = approver.data?.route ?? 'head';
  if (!approver.data || (route !== 'hr' && !head)) return null;
  const who = head ? `${head.name}${head.position ? ` · ${head.position}` : ''}` : '';
  return (
    <div className="flex items-center gap-2 rounded-xl bg-subtle px-3 py-2.5 text-[13px] text-ink-2 sm:col-span-2">
      <UserCheck className="size-4 text-brand-500" />
      {route === 'hr' ? tr('Your request goes to HR for approval') : route === 'head_then_hr' ? tr('Your request goes to {name}, then to HR for final approval', { name: who }) : tr('Your request goes to {name}', { name: who })}
    </div>
  );
}

function FilePick({ file, onFile, required, error }: { file: File | null; onFile: (f: File | null) => void; required?: boolean; error?: string }) {
  return (
    <Field label={required ? tr('Document (required)') : tr('Document (optional)')} className="sm:col-span-2" error={error} hint={tr('Photo or PDF, up to 8 MB.')}>
      <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong px-3 text-sm text-ink-2 hover:bg-subtle">
        <Paperclip className="size-4 text-muted" />
        <span className="truncate">{file ? file.name : tr('Choose a file')}</span>
        <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </label>
    </Field>
  );
}

function Shell({ title, icon, busy, ready, onSend, onClose, children }: { title: string; icon: ReactNode; busy: boolean; ready: boolean; onSend: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Modal open onClose={onClose} title={title} width={560} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" icon={icon} loading={busy} disabled={!ready} onClick={onSend}>{tr('Send request')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Modal>
  );
}

function LeaveForm({ date, balances, onClose }: { date?: string; balances: Balance[]; onClose: () => void }) {
  const day = date ?? iso(new Date());
  const [f, setF] = useState({ leave_type_id: String(balances[0]?.leave_type_id ?? ''), part: 'full' as LeaveRequest['part'], start_date: day, end_date: day, start_time: '13:00', end_time: '15:00', reason: '', substitute_id: '' });
  const [file, setFile] = useState<File | null>(null);
  const type = balances.find((b) => String(b.leave_type_id) === f.leave_type_id);
  const single = f.part !== 'full';
  const submit = useAction(() => send('/leave/requests', { ...f, end_date: single ? f.start_date : f.end_date, substitute_id: f.substitute_id ? Number(f.substitute_id) : undefined, ...(f.part === 'time' ? {} : { start_time: undefined, end_time: undefined }) }, file, 'attachment'),
    { success: tr('Leave requested. You will be notified when it is decided.'), invalidate: AFTER('leave'), onSuccess: onClose });
  const err = (k: string) => fieldError(submit.error, k);
  return (
    <Shell title={tr('Request leave')} icon={<Plane className="size-4" />} busy={submit.isPending} ready={!!f.leave_type_id && !!f.reason.trim() && !(type?.requires_attachment && !file)} onSend={() => submit.mutate(undefined)} onClose={onClose}>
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
        <Field label={tr('To')} error={err('end_date')}><Input type="date" value={f.end_date} min={f.start_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
      )}
      <Field label={tr('Reason')} className="sm:col-span-2" error={err('reason')}>
        <Textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr('e.g. Family event in Siem Reap')} />
      </Field>
      <FilePick file={file} onFile={setFile} required={type?.requires_attachment} error={err('attachment')} />
      <SubstituteSelect className="sm:col-span-2" value={f.substitute_id} onChange={(v) => setF({ ...f, substitute_id: v })} />
      <Approver />
    </Shell>
  );
}

function MissedForm({ date, onClose }: { date?: string; onClose: () => void }) {
  const sessions = useTimetables();
  const types = useQuery({ queryKey: ['correction-types'], queryFn: () => api<{ data: CorrectionType[] }>('/corrections/types').then((r) => r.data.filter((t) => t.active)) });
  const [f, setF] = useState({ work_date: date ?? iso(new Date()), timetable_id: '', punch_type: 'in' as 'in' | 'out', requested_time: '', correction_type_id: '', reason: '' });
  const [file, setFile] = useState<File | null>(null);
  const session = sessions.data?.find((s) => String(s.id) === f.timetable_id) ?? sessions.data?.[0];
  const typeId = f.correction_type_id || String(types.data?.[0]?.id ?? '');
  const type = types.data?.find((t) => String(t.id) === typeId);
  // The session's start or end is the usual answer; people change it when it was different.
  const time = f.requested_time || (session ? (f.punch_type === 'in' ? session.start_time : session.end_time).slice(0, 5) : '');
  const submit = useAction(() => send('/corrections', { ...f, timetable_id: session?.id, requested_time: time, correction_type_id: typeId || undefined }, file, 'photo'),
    { success: tr('Missed punch sent. It is added to your attendance once approved.'), invalidate: AFTER('missed'), onSuccess: onClose });
  const err = (k: string) => fieldError(submit.error, k);
  return (
    <Shell title={tr('Fix a missed punch')} icon={<Fingerprint className="size-4" />} busy={submit.isPending} ready={!!time && !!f.reason.trim() && !(type?.requires_attachment && !file)} onSend={() => submit.mutate(undefined)} onClose={onClose}>
      <Field label={tr('Day')} error={err('work_date')}>
        <Input type="date" value={f.work_date} max={iso(new Date())} onChange={(e) => setF({ ...f, work_date: e.target.value })} />
      </Field>
      <Field label={tr('Session')} error={err('timetable_id')}>
        <Select value={String(session?.id ?? '')} onChange={(e) => setF({ ...f, timetable_id: e.target.value, requested_time: '' })}>
          {sessions.data?.map((s) => <option key={s.id} value={s.id}>{tr(s.name)} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</option>)}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Tabs<'in' | 'out'> value={f.punch_type} onChange={(punch_type) => setF({ ...f, punch_type, requested_time: '' })} items={[{ value: 'in', label: tr('Clock in') }, { value: 'out', label: tr('Clock out') }]} />
      </div>
      <Field label={tr('Time')} error={err('requested_time')}>
        <Input type="time" value={time} onChange={(e) => setF({ ...f, requested_time: e.target.value })} />
      </Field>
      <Field label={tr('Type')} error={err('correction_type_id')}>
        <Select value={typeId} onChange={(e) => setF({ ...f, correction_type_id: e.target.value })}>
          {types.data?.map((t) => <option key={t.id} value={t.id}>{tr(t.name)}</option>)}
        </Select>
      </Field>
      <Field label={tr('Reason')} className="sm:col-span-2" error={err('reason')}>
        <Textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr('e.g. Phone battery died before I could clock out')} />
      </Field>
      <FilePick file={file} onFile={setFile} required={type?.requires_attachment} error={err('photo')} />
      <Approver />
    </Shell>
  );
}

function OvertimeForm({ date, onClose }: { date?: string; onClose: () => void }) {
  const [f, setF] = useState({ work_date: date ?? iso(new Date()), start_time: '17:00', end_time: '19:00', reason: '' });
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const minutes = toMin(f.end_time) - toMin(f.start_time);
  const submit = useAction(() => api('/overtime', { method: 'POST', body: f }),
    { success: tr('Overtime sent for approval.'), invalidate: AFTER('overtime'), onSuccess: onClose });
  const err = (k: string) => fieldError(submit.error, k);
  return (
    <Shell title={tr('Request overtime')} icon={<Send className="size-4" />} busy={submit.isPending} ready={minutes > 0 && !!f.reason.trim()} onSend={() => submit.mutate(undefined)} onClose={onClose}>
      <Field label={tr('Day')} className="sm:col-span-2" error={err('work_date')}>
        <Input type="date" value={f.work_date} onChange={(e) => setF({ ...f, work_date: e.target.value })} />
      </Field>
      <Field label={tr('From')} error={err('start_time')}><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
      <Field label={tr('To')} error={err('end_time')} hint={minutes > 0 ? tr('{time} of overtime', { time: hm(minutes) }) : tr('The end time must be after the start time.')}>
        <Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} />
      </Field>
      <Field label={tr('Reason')} className="sm:col-span-2" error={err('reason')}>
        <Textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr('e.g. Month-end stock count')} />
      </Field>
      <div className="flex items-center gap-2 text-[13px] text-muted sm:col-span-2"><Clock3 className="size-4" />{tr('Approved overtime is counted in your monthly report.')}</div>
      <Approver />
    </Shell>
  );
}
