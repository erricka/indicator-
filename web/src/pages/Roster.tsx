import { useQuery } from '@tanstack/react-query';
import { CalendarOff, CalendarPlus, ChevronLeft, ChevronRight, Repeat, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Button, Card, Chip, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt, iso, monthKey, parse } from '@/lib/format';
import { fieldError, useAction, useDepartments, useShifts } from '@/lib/hooks';
import type { Employee } from '@/lib/types';
import { tr } from '@/lib/i18n';

type Override = {
  id: number; user_id: number | null; department_id: number | null; start_date: string; end_date: string; kind: 'day_off' | 'work_day' | 'shift'; note: string | null;
  user: { id: number; name: string; employee_code: string } | null; department: { id: number; name: string } | null; shift: { id: number; name: string } | null;
};
const KIND = { day_off: { label: tr('Day off'), tone: 'gray' }, work_day: { label: tr('Extra working day'), tone: 'blue' }, shift: { label: tr('Shift change'), tone: 'purple' } } as const;

export function RosterPage() {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [adding, setAdding] = useState(false);
  const from = `${month}-01`;
  const end = new Date(parse(from).getFullYear(), parse(from).getMonth() + 1, 0);
  const list = useQuery({ queryKey: ['roster', month], queryFn: () => api<{ data: Override[] }>('/roster', { query: { from, to: iso(end) } }).then((r) => r.data) });
  const remove = useAction((id: number) => api(`/roster/${id}`, { method: 'DELETE' }), { success: tr('Removed from the roster.'), invalidate: [['roster'], ['grid']] });
  const shiftMonth = (n: number) => { const d = parse(from); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };

  return (
    <div className="pb-10">
      <PageHeader title={tr('Roster')} subtitle={tr('One-off changes to the normal schedule: swap days off, add a working Saturday, or move someone to another shift.')} actions={<Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setAdding(true)}>{tr('Add change')}</Button>} />
      <div className="flex items-center gap-2 px-4 pb-4 sm:px-6">
        <Button size="sm" variant="ghost" onClick={() => shiftMonth(-1)} aria-label={tr('Previous month')}><ChevronLeft className="size-4" /></Button>
        <div className="min-w-40 text-center text-[15px] font-semibold text-ink">{fmt.month(month)}</div>
        <Button size="sm" variant="ghost" onClick={() => shiftMonth(1)} aria-label={tr('Next month')}><ChevronRight className="size-4" /></Button>
      </div>
      <Card className="mx-4 overflow-hidden sm:mx-6">
        {list.data?.length === 0 && <Empty icon={<Repeat className="size-5" />} title={tr('No roster changes this month')} body={tr('Everyone works their normal shift.')} />}
        <ul className="divide-y divide-line">
          {list.data?.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="w-36 text-sm font-semibold text-ink">{fmt.range(o.start_date, o.end_date)}</div>
              <div className="flex min-w-[200px] flex-1 items-center gap-3">
                {o.user ? <Avatar name={o.user.name} size={34} /> : <span className="grid size-[34px] place-items-center rounded-full bg-subtle text-muted"><CalendarOff className="size-4" /></span>}
                <div>
                  <div className="font-medium text-ink">{o.user?.name ?? `Everyone in ${o.department?.name}`}</div>
                  {o.note && <div className="text-[13px] text-muted">{o.note}</div>}
                </div>
              </div>
              <Chip tone={KIND[o.kind].tone}>{o.kind === 'shift' ? `→ ${o.shift?.name}` : KIND[o.kind].label}</Chip>
              <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-red-600" onClick={() => remove.mutate(o.id)} aria-label={tr('Remove')}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      </Card>
      {adding && <AddOverride onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddOverride({ onClose }: { onClose: () => void }) {
  const [who, setWho] = useState<'person' | 'department'>('person');
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });
  const departments = useDepartments();
  const shifts = useShifts();
  const today = iso(new Date());
  const [f, setF] = useState({ user_id: '', department_id: '', start_date: today, end_date: today, kind: 'day_off', shift_id: '', note: '' });
  const save = useAction(
    () => api('/roster', { method: 'POST', body: { user_id: who === 'person' ? Number(f.user_id) || null : null, department_id: who === 'department' ? Number(f.department_id) || null : null, start_date: f.start_date, end_date: f.end_date, kind: f.kind, shift_id: f.kind === 'shift' ? Number(f.shift_id) || null : null, note: f.note || null } }),
    { success: tr('Roster updated. Reports adjust automatically.'), invalidate: [['roster'], ['grid']], onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={tr('Add roster change')} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
      <div className="space-y-4">
        <Tabs value={who} onChange={setWho} items={[{ value: 'person', label: tr('One person') }, { value: 'department', label: tr('Whole department') }]} />
        {who === 'person' ? (
          <Field label={tr('Person')} error={fieldError(save.error, 'user_id')}><Select value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}><option value="">{tr('Choose…')}</option>{people.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.employee_code}</option>)}</Select></Field>
        ) : (
          <Field label={tr('Department')} error={fieldError(save.error, 'department_id')}><Select value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value })}><option value="">{tr('Choose…')}</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('From')}><Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: e.target.value > f.end_date ? e.target.value : f.end_date })} /></Field>
          <Field label={tr('To')} error={fieldError(save.error, 'end_date')}><Input type="date" value={f.end_date} min={f.start_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
        </div>
        <Field label={tr('Change')}>
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="day_off">{tr('Day off (not counted as absent)')}</option>
            <option value="work_day">{tr('Working day (e.g. a Saturday or a holiday)')}</option>
            <option value="shift">{tr('Different shift')}</option>
          </Select>
        </Field>
        {f.kind === 'shift' && <Field label={tr('Shift')} error={fieldError(save.error, 'shift_id')}><Select value={f.shift_id} onChange={(e) => setF({ ...f, shift_id: e.target.value })}><option value="">{tr('Choose…')}</option>{shifts.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>}
        <Field label={tr('Note')}><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={tr('Swapped with Saturday event')} className="min-h-[64px]" /></Field>
      </div>
    </Modal>
  );
}
