import { Building, ChevronDown, ChevronRight, GitBranch, Network, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Avatar, Button, Card, Chip, cx, Empty, Field, Input, Modal, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { iso } from '@/lib/format';
import { fieldError, useAction, useDepartments, useShifts, useSites } from '@/lib/hooks';
import type { Department, Employee } from '@/lib/types';
import { tr } from '@/lib/i18n';

const KINDS = [
  { value: 'branch', label: tr('Branch / office') },
  { value: 'department', label: tr('Department') },
  { value: 'team', label: tr('Team') },
  { value: 'unit', label: tr('Unit') },
];

export function StructurePage() {
  const departments = useDepartments();
  const [editing, setEditing] = useState<Partial<Department> | null>(null);
  const tree = useMemo(() => {
    const all = departments.data ?? [];
    const children = (id: number | null) => all.filter((d) => d.parent_id === id);
    return { all, children };
  }, [departments.data]);
  const roots = tree.children(null);

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Company Structure')}
        subtitle={tr('Branches, departments and teams. The head of each unit approves requests from the people in it and below it.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ parent_id: roots[0]?.id ?? null, kind: 'department' })}>{tr('Add unit')}</Button>}
      />
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[1fr_340px]">
        <Card className="p-3 sm:p-4">
          {roots.length === 0 && !departments.isLoading && <Empty icon={<Network className="size-5" />} title={tr('No structure yet')} body={tr('Start with your head office, then add departments under it.')} />}
          {roots.map((d) => <Node key={d.id} d={d} depth={0} childrenOf={tree.children} onEdit={setEditing} onAdd={(parent) => setEditing({ parent_id: parent.id, kind: parent.kind === 'branch' ? 'department' : 'team' })} />)}
        </Card>
        <Card className="h-fit p-5">
          <div className="text-[15px] font-semibold text-ink">{tr('How approvals flow')}</div>
          <ol className="mt-3 space-y-3 text-sm text-muted">
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600 dark:bg-brand-500/15">1</span>{tr("Requests go to the head of the requester's unit.")}</li>
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600 dark:bg-brand-500/15">2</span>{tr("If that unit has no head (or the head is the requester), they go up to the parent unit's head.")}</li>
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600 dark:bg-brand-500/15">3</span>{tr('If nobody is found, company admins approve.')}</li>
          </ol>
          <div className="mt-5 grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl border border-line p-3"><div className="text-2xl font-semibold text-ink">{tree.all.length}</div><div className="text-xs text-muted">{tr('Units')}</div></div>
            <div className="rounded-xl border border-line p-3"><div className="text-2xl font-semibold text-ink">{tree.all.reduce((a, d) => a + d.members_count, 0)}</div><div className="text-xs text-muted">{tr('People placed')}</div></div>
          </div>
        </Card>
      </div>
      {editing && <UnitModal unit={editing} all={tree.all} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Node({ d, depth, childrenOf, onEdit, onAdd }: { d: Department; depth: number; childrenOf: (id: number) => Department[]; onEdit: (d: Department) => void; onAdd: (d: Department) => void }) {
  const [open, setOpen] = useState(true);
  const kids = childrenOf(d.id);
  const Icon = d.kind === 'branch' ? Building : d.kind === 'team' ? Users : GitBranch;
  return (
    <div className={cx(depth > 0 && 'ml-5 border-l border-line pl-4 sm:ml-7 sm:pl-5')}>
      <div className="group my-1.5 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 hover:border-line-strong hover:shadow-card">
        <button onClick={() => setOpen((o) => !o)} className={cx('grid size-6 place-items-center rounded-md text-muted', kids.length === 0 && 'invisible')} aria-label={open ? tr('Collapse') : tr('Expand')}>
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        <span className="grid size-9 place-items-center rounded-[10px] border border-line-strong bg-subtle text-ink-2"><Icon className="size-4" /></span>
        <div className="min-w-[140px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{d.name}</span>
            {d.code && <span className="text-xs font-medium text-muted">{d.code}</span>}
            <Chip className="h-6">{KINDS.find((k) => k.value === (d.kind ?? 'unit'))?.label ?? d.kind}</Chip>
          </div>
          <div className="mt-0.5 text-[13px] text-muted">{d.members_count} {d.members_count === 1 ? 'person' : 'people'}</div>
        </div>
        {d.head ? (
          <div className="flex items-center gap-2 rounded-lg bg-subtle px-2.5 py-1.5">
            <Avatar name={d.head.name} size={26} />
            <div className="leading-tight"><div className="text-[13px] font-semibold text-ink">{d.head.name}</div><div className="text-[11px] text-muted">{tr('Head · approver')}</div></div>
          </div>
        ) : (
          <span className="text-xs text-muted">{tr('No head — approvals go up')}</span>
        )}
        <div className="flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
          <button onClick={() => onAdd(d)} className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Add sub-unit')}><Plus className="size-4" /></button>
          <button onClick={() => onEdit(d)} className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Edit')}><Pencil className="size-4" /></button>
        </div>
      </div>
      {open && kids.map((k) => <Node key={k.id} d={k} depth={depth + 1} childrenOf={childrenOf} onEdit={onEdit} onAdd={onAdd} />)}
    </div>
  );
}

function UnitModal({ unit, all, onClose }: { unit: Partial<Department>; all: Department[]; onClose: () => void }) {
  const shifts = useShifts();
  const sites = useSites();
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });
  const [form, setForm] = useState({
    name: unit.name ?? '', code: unit.code ?? '', kind: unit.kind ?? 'department', parent_id: unit.parent_id ? String(unit.parent_id) : '',
    head_user_id: unit.head ? String(unit.head.id) : '', default_shift_id: unit.default_shift_id ? String(unit.default_shift_id) : '', location_ids: unit.location_ids ?? [],
  });
  // Changing an existing unit's hours takes effect on a date; earlier days keep the old hours.
  const [shiftFrom, setShiftFrom] = useState(() => iso(new Date()));
  const shiftChanged = !!unit.id && form.default_shift_id !== (unit.default_shift_id ? String(unit.default_shift_id) : '');
  const body = () => ({
    ...form, code: form.code || null, parent_id: form.parent_id ? Number(form.parent_id) : null, head_user_id: form.head_user_id ? Number(form.head_user_id) : null,
    default_shift_id: form.default_shift_id ? Number(form.default_shift_id) : null, ...(shiftChanged ? { effective_from: shiftFrom } : {}),
  });
  const save = useAction(() => api(unit.id ? `/departments/${unit.id}` : '/departments', { method: unit.id ? 'PATCH' : 'POST', body: body() }), { success: tr('Structure saved.'), invalidate: [['departments'], ['grid'], ['monthly'], ['daily'], ['dashboard']], onSuccess: onClose });
  const remove = useAction(() => api(`/departments/${unit.id}`, { method: 'DELETE' }), { success: tr('Unit removed.'), invalidate: [['departments']], onSuccess: onClose });
  const descendants = (id: number): number[] => all.filter((d) => d.parent_id === id).flatMap((d) => [d.id, ...descendants(d.id)]);
  const blocked = unit.id ? [unit.id, ...descendants(unit.id)] : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={unit.id ? tr('Edit {name}', { name: unit.name ?? '' }) : tr('Add unit')}
      footer={
        <>
          {unit.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => confirm(tr('Remove this unit? People in it keep their accounts.')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Name')} error={fieldError(save.error, 'name')} className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr('Sales & Marketing')} autoFocus /></Field>
        <Field label={tr('Code')} error={fieldError(save.error, 'code')}><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="SAL" /></Field>
        <Field label={tr('Type')}>
          <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>
        </Field>
        <Field label={tr('Part of')} className="sm:col-span-2">
          <Select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
            <option value="">{tr('— Top level —')}</option>
            {all.filter((d) => !blocked.includes(d.id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label={tr('Head (approver)')} className="sm:col-span-2" hint={tr('Make them a Supervisor so they can approve from the app.')}>
          <Select value={form.head_user_id} onChange={(e) => setForm({ ...form, head_user_id: e.target.value })}>
            <option value="">{tr('No head')}</option>
            {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
          </Select>
        </Field>
        <Field label={tr('Default working hours')} className="sm:col-span-2">
          <Select value={form.default_shift_id} onChange={(e) => setForm({ ...form, default_shift_id: e.target.value })}>
            <option value="">{tr('Company default')}</option>
            {shifts.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        {shiftChanged && (
          <Field label={tr('New hours take effect on')} className="sm:col-span-2" hint={tr('Days before keep the old hours in reports.')} error={fieldError(save.error, 'effective_from')}>
            <Input type="date" value={shiftFrom} onChange={(e) => setShiftFrom(e.target.value)} />
          </Field>
        )}
        {sites.data && sites.data.length > 0 && (
          <div className="sm:col-span-2">
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{tr('Check-in sites for this unit')}</div>
            <div className="flex flex-wrap gap-2">
              {sites.data.map((s) => {
                const on = form.location_ids.includes(s.id);
                return <button key={s.id} type="button" onClick={() => setForm({ ...form, location_ids: on ? form.location_ids.filter((x) => x !== s.id) : [...form.location_ids, s.id] })} className={cx('h-8 rounded-lg border px-3 text-[13px] font-medium', on ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-line-strong text-ink-2')}>{s.name}</button>;
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
