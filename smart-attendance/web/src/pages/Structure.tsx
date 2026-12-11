import { AlertTriangle, Building, ChevronDown, ChevronRight, GitBranch, Network, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { Link } from 'react-router';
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

/** Everyone active in the company: the same staff records the Employees page shows. */
const usePeople = () => useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });

const roleLabel = (r: Employee['role']) => (r === 'admin' ? tr('Admin') : r === 'supervisor' ? tr('Supervisor') : tr('Staff'));

export function StructurePage() {
  const departments = useDepartments();
  const people = usePeople();
  const [editing, setEditing] = useState<Partial<Department> | null>(null);
  const [removing, setRemoving] = useState<Department | null>(null);
  const tree = useMemo(() => {
    const all = departments.data ?? [];
    const ids = new Set(all.map((d) => d.id));
    // A unit whose parent is gone still shows, at the top.
    const children = (id: number | null) => all.filter((d) => (id === null ? d.parent_id === null || !ids.has(d.parent_id) : d.parent_id === id));
    const members = (id: number) => (people.data ?? []).filter((p) => p.department_id === id);
    const total = (id: number): number => members(id).length + children(id).reduce((a, c) => a + total(c.id), 0);
    return { all, children, members, total };
  }, [departments.data, people.data]);
  const roots = tree.children(null);
  const unplaced = (people.data ?? []).filter((p) => p.department_id === null);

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
          {roots.map((d) => <Node key={d.id} d={d} depth={0} tree={tree} people={people.data ?? []} onEdit={setEditing} onAdd={(parent) => setEditing({ parent_id: parent.id, kind: parent.kind === 'branch' ? 'department' : 'team' })} onRemove={setRemoving} />)}
        </Card>
        <div className="space-y-4">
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
        {unplaced.length > 0 && (
          <Card className="h-fit border-amber-300 p-5 dark:border-amber-500/40">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink"><AlertTriangle className="size-4 text-amber-600" />{tr('Not in any unit ({n})', { n: unplaced.length })}</div>
            <p className="mt-1 text-[13px] text-muted">{tr('No supervisor sees these people and their requests go to the admins. Open each one and choose a department.')}</p>
            <div className="mt-3 space-y-1">
              {unplaced.map((p) => (
                <Link key={p.id} to={`/company/employees?open=${p.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-subtle">
                  <Avatar name={p.name} src={p.avatar_url} size={26} />
                  <span className="flex-1 text-sm font-medium text-ink">{p.name}</span>
                  <span className="text-xs text-muted">{p.employee_code} · {roleLabel(p.role)}</span>
                </Link>
              ))}
            </div>
          </Card>
        )}
        </div>
      </div>
      {editing && <UnitModal unit={editing} all={tree.all} onClose={() => setEditing(null)} onRemove={(d) => { setEditing(null); setRemoving(d); }} />}
      {removing && <RemoveUnitModal unit={removing} all={tree.all} people={tree.members(removing.id).length} onClose={() => setRemoving(null)} />}
    </div>
  );
}

type Tree = { children: (id: number | null) => Department[]; members: (id: number) => Employee[]; total: (id: number) => number };

function Node({ d, depth, tree, people, onEdit, onAdd, onRemove }: { d: Department; depth: number; tree: Tree; people: Employee[]; onEdit: (d: Department) => void; onAdd: (d: Department) => void; onRemove: (d: Department) => void }) {
  const [open, setOpen] = useState(true);
  const [showPeople, setShowPeople] = useState(false);
  const kids = tree.children(d.id);
  const members = tree.members(d.id);
  const total = tree.total(d.id);
  const head = d.head ? people.find((p) => p.id === d.head!.id) : undefined;
  const Icon = d.kind === 'branch' ? Building : d.kind === 'team' ? Users : GitBranch;
  return (
    <div className={cx(depth > 0 && 'ml-5 border-l border-line pl-4 sm:ml-7 sm:pl-5')}>
      <div className="group my-1.5 rounded-xl border border-line bg-surface hover:border-line-strong hover:shadow-card">
        <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
          <button onClick={() => setOpen((o) => !o)} className={cx('grid size-6 place-items-center rounded-md text-muted', kids.length === 0 && 'invisible')} aria-label={open ? tr('Collapse') : tr('Expand')}>
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          <span className="grid size-9 place-items-center rounded-[10px] border border-line-strong bg-subtle text-ink-2"><Icon className="size-4" /></span>
          <button type="button" onClick={() => setShowPeople((v) => !v)} className="min-w-[140px] flex-1 text-left" aria-expanded={showPeople}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">{d.name}</span>
              {d.code && <span className="text-xs font-medium text-muted">{d.code}</span>}
              <Chip className="h-6">{KINDS.find((k) => k.value === (d.kind ?? 'unit'))?.label ?? d.kind}</Chip>
            </div>
            <div className="mt-0.5 text-[13px] text-muted">
              {tr('{n} people', { n: members.length })}{total !== members.length ? ` · ${tr('{n} with sub-units', { n: total })}` : ''}
              <span className="ml-2 font-medium text-brand-600">{showPeople ? tr('Hide people') : tr('Show people')}</span>
            </div>
          </button>
          {d.head ? (
            <div className={cx('flex items-center gap-2 rounded-lg px-2.5 py-1.5', head?.role === 'staff' ? 'bg-amber-50 dark:bg-amber-500/15' : 'bg-subtle')}>
              <Avatar name={d.head.name} src={head?.avatar_url} size={26} />
              <div className="leading-tight">
                <div className="text-[13px] font-semibold text-ink">{d.head.name}</div>
                <div className={cx('text-[11px]', head?.role === 'staff' ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-muted')}>{head?.role === 'staff' ? tr('Staff: cannot approve') : tr('Head · approver')}</div>
              </div>
            </div>
          ) : (
            <span className="text-xs text-muted">{tr('No head — approvals go up')}</span>
          )}
          <div className="flex gap-1">
            <button onClick={() => onAdd(d)} className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Add sub-unit')} aria-label={tr('Add sub-unit')}><Plus className="size-4" /></button>
            <button onClick={() => onEdit(d)} className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Edit')} aria-label={tr('Edit')}><Pencil className="size-4" /></button>
            <button onClick={() => onRemove(d)} className="rounded-lg p-2 text-muted hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15" title={tr('Delete')} aria-label={tr('Delete')}><Trash2 className="size-4" /></button>
          </div>
        </div>
        {showPeople && (
          <div className="border-t border-line px-3 py-2">
            {members.length === 0 && <div className="px-2 py-1.5 text-[13px] text-muted">{tr('Nobody in this unit itself.')}</div>}
            <div className="grid gap-1 sm:grid-cols-2">
              {members.map((p) => (
                <Link key={p.id} to={`/company/employees?open=${p.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-subtle">
                  <Avatar name={p.name} src={p.avatar_url} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{p.name}</span>
                    <span className="block truncate text-xs text-muted">{p.position ?? p.employee_code}</span>
                  </span>
                  {p.role !== 'staff' && <Chip className="h-6" tone={p.role === 'admin' ? 'blue' : 'green'}>{roleLabel(p.role)}</Chip>}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
      {open && kids.map((k) => <Node key={k.id} d={k} depth={depth + 1} tree={tree} people={people} onEdit={onEdit} onAdd={onAdd} onRemove={onRemove} />)}
    </div>
  );
}

function UnitModal({ unit, all, onClose, onRemove }: { unit: Partial<Department>; all: Department[]; onClose: () => void; onRemove: (d: Department) => void }) {
  const shifts = useShifts();
  const sites = useSites();
  const people = usePeople();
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
  const descendants = (id: number): number[] => all.filter((d) => d.parent_id === id).flatMap((d) => [d.id, ...descendants(d.id)]);
  const blocked = unit.id ? [unit.id, ...descendants(unit.id)] : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={unit.id ? tr('Edit {name}', { name: unit.name ?? '' }) : tr('Add unit')}
      footer={
        <>
          {unit.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => onRemove(unit as Department)}>{tr('Delete')}</Button>}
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
        <Field label={tr('Head (approver)')} className="sm:col-span-2" error={fieldError(save.error, 'head_user_id')} hint={tr('Only supervisors and admins can head a unit: they approve its requests. To pick someone else, make them a supervisor on the Employees page first.')}>
          <Select value={form.head_user_id} onChange={(e) => setForm({ ...form, head_user_id: e.target.value })}>
            <option value="">{tr('No head')}</option>
            {people.data?.filter((p) => p.role !== 'staff' || String(p.id) === form.head_user_id).map((p) => <option key={p.id} value={p.id}>{p.name} · {roleLabel(p.role)}</option>)}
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

/** Deletes a unit; its people and sub-units move to the unit above it, or one the admin picks. */
function RemoveUnitModal({ unit, all, people, onClose }: { unit: Department; all: Department[]; people: number; onClose: () => void }) {
  const descendants = (id: number): number[] => all.filter((d) => d.parent_id === id).flatMap((d) => [d.id, ...descendants(d.id)]);
  const blocked = [unit.id, ...descendants(unit.id)];
  const subUnits = all.filter((d) => d.parent_id === unit.id).length;
  const [moveTo, setMoveTo] = useState(unit.parent_id && !blocked.includes(unit.parent_id) ? String(unit.parent_id) : '');
  const remove = useAction(() => api(`/departments/${unit.id}`, { method: 'DELETE', body: { move_to: moveTo ? Number(moveTo) : null } }), {
    success: tr('Unit deleted.'), invalidate: [['departments'], ['employees'], ['grid'], ['monthly'], ['daily'], ['dashboard']], onSuccess: onClose,
  });
  const empty = people === 0 && subUnits === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={tr('Delete {name}?', { name: unit.name })}
      footer={
        <>
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button variant="danger" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate(undefined)}>{tr('Delete unit')}</Button>
        </>
      }
    >
      {empty ? (
        <p className="text-sm text-muted">{tr('Nobody is in this unit and it has no sub-units. It is removed from the structure.')}</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">{tr('{people} people and {units} sub-units are in this unit. They move to the unit you choose; nobody loses their account or attendance.', { people, units: subUnits })}</p>
          <Field label={tr('Move them to')}>
            <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">{tr('— No unit (top level) —')}</option>
              {all.filter((d) => !blocked.includes(d.id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
        </div>
      )}
    </Modal>
  );
}
