import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PhotoPicker } from '@/components/PhotoPicker';
import { JobHistory, RecordChanges } from '@/components/JobHistory';
import { Copy, KeyRound, Mail, Monitor, Pencil, Phone, QrCode, Search, Smartphone, UserMinus, UserPlus, Users } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Avatar, Button, Card, Checkbox, Chip, cx, Drawer, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Toggle, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth, useTenantUser } from '@/lib/auth';
import { fmt, iso } from '@/lib/format';
import { errorText, fieldError, useAction, useDebounced, useDepartments, useShifts, useSites } from '@/lib/hooks';
import type { Employee, Role } from '@/lib/types';
import { formatDate, tr } from '@/lib/i18n';

const ROLE_TONE = { admin: 'blue', supervisor: 'teal', staff: 'gray' } as const;

export function EmployeesPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [editing, setEditing] = useState<Employee | 'new' | null>(params.get('new') ? 'new' : null);
  const [invite, setInvite] = useState<Employee | null>(null);
  const [created, setCreated] = useState<{ employee: Employee; password: string | null; promoted?: boolean } | null>(null);
  const term = useDebounced(search);
  const departments = useDepartments();
  const list = useQuery({
    queryKey: ['employees', term, department, role, status],
    queryFn: () => api<{ data: Employee[]; meta: { total: number } }>('/employees', { query: { search: term, department_id: department, role, status, per_page: 200 } }),
    placeholderData: (p) => p,
  });

  useEffect(() => {
    const id = params.get('open');
    if (id && list.data) {
      const found = list.data.data.find((e) => String(e.id) === id);
      if (found) setEditing(found);
      setParams({}, { replace: true });
    }
  }, [params, list.data, setParams]);

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Employees')}
        subtitle={tr('Create accounts, set where and how people may check in, and connect their app.')}
        actions={can('staff.create', 'staff.manage') && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>{tr('Add employee')}</Button>}
      />
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6">
        <Tabs value={status} onChange={setStatus} items={[{ value: 'active', label: tr('Active') }, { value: 'inactive', label: tr('Inactive') }]} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Input icon={<Search className="size-4" />} placeholder={tr('Name, ID or email')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-60" />
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-48">
            <option value="">{tr('All departments')}</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-36">
            <option value="">{tr('All roles')}</option>
            <option value="admin">{tr('Admin')}</option>
            <option value="supervisor">{tr('Supervisor')}</option>
            <option value="staff">{tr('Staff')}</option>
          </Select>
        </div>
      </div>
      <Card className="mx-4 overflow-hidden sm:mx-6">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-subtle text-[13px] text-ink-2">
              <tr>
                {[tr('Employee'), 'ID', tr('Department'), tr('Role'), tr('Joined'), tr('Last sign-in'), ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {list.isLoading && [0, 1, 2, 3].map((i) => <tr key={i} className="border-t border-line"><td colSpan={7} className="px-4 py-3"><Skeleton className="h-10" /></td></tr>)}
              {list.data?.data.map((e) => (
                <tr key={e.id} className="border-t border-line hover:bg-subtle/50">
                  <td className="px-4 py-3">
                    <button className="flex items-center gap-3 text-left" onClick={() => setEditing(e)}>
                      <Avatar name={e.name} size={38} src={e.avatar_url} />
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">{e.name}</span>
                        <span className="block text-[13px] text-muted">{e.position ?? e.email ?? '—'}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-2 tabular-nums">{e.employee_code}</td>
                  <td className="px-4 py-3 text-ink-2">{e.department?.name ?? '—'}</td>
                  <td className="px-4 py-3"><Chip tone={ROLE_TONE[e.role]} className="capitalize">{e.role}</Chip></td>
                  <td className="px-4 py-3 text-muted">{e.hire_date ? `${fmt.day(e.hire_date)} ${e.hire_date.slice(0, 4)}` : '—'}</td>
                  <td className="px-4 py-3 text-muted">{e.last_login_at ? fmt.ago(e.last_login_at) : <span className="text-amber-600">{tr('Never — send invite')}</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Connect app (invite QR)')} onClick={() => setInvite(e)}><QrCode className="size-4" /></button>
                      <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Edit')} onClick={() => setEditing(e)}><Pencil className="size-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 && <Empty icon={<Users className="size-5" />} title={tr('No employees found')} body={tr('Change the filters, or add someone new.')} />}
        </div>
        <div className="border-t border-line px-4 py-3 text-[13px] text-muted">{tr(status === 'active' ? '{n} active employees' : '{n} inactive employees', { n: list.data?.meta.total ?? 0 })}</div>
      </Card>

      {editing && (
        <EmployeeDrawer
          employee={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onCreated={(employee, password, promoted) => (setEditing(null), setCreated({ employee, password, promoted }))}
        />
      )}
      <InviteModal employee={invite ?? created?.employee ?? null} password={created?.password ?? null} promoted={created?.promoted} onClose={() => (setInvite(null), setCreated(null))} />
    </div>
  );
}

/**
 * Contact details from the person's profile. The server only sends a record to HR admins
 * and to supervisors of the person's unit, so this is never shown to other staff.
 */
function ContactCard({ employee: e }: { employee: Employee }) {
  const row = (label: string, value: ReactNode) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium text-ink">{value}</dd>
    </div>
  );
  return (
    <section className="rounded-2xl border border-line bg-subtle/60 p-4" aria-label={tr('Contact details')}>
      <div className="mb-3 flex items-center gap-3">
        <Avatar name={e.name} size={44} src={e.avatar_url} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold text-ink">{e.name}</div>
          <div className="text-[13px] text-muted">{e.employee_code}</div>
        </div>
        <Chip tone={e.status === 'active' ? 'green' : 'gray'}>{e.status === 'active' ? tr('Active') : tr('Inactive')}</Chip>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        {row(tr('Phone number'), e.phone ? <a href={`tel:${e.phone}`} className="inline-flex items-center gap-1.5 text-brand-600 hover:underline"><Phone className="size-3.5" />{e.phone}</a> : '—')}
        {row(tr('Email'), e.email ? <a href={`mailto:${e.email}`} className="inline-flex items-center gap-1.5 text-brand-600 hover:underline"><Mail className="size-3.5" />{e.email}</a> : '—')}
        {row(tr('Department'), e.department?.name ?? '—')}
        {row(tr('Position'), e.position ?? '—')}
      </dl>
      <SignIns employeeId={e.id} />
    </section>
  );
}

type SignInRow = { at: string; device: 'phone' | 'computer'; app: boolean; ip: string | null };

/** The person's latest sign-ins: when, phone or computer, and the IP address. */
function SignIns({ employeeId }: { employeeId: number }) {
  const q = useQuery({ queryKey: ['employee-sign-ins', employeeId], queryFn: () => api<{ data: SignInRow[] }>(`/employees/${employeeId}/sign-ins`).then((r) => r.data) });
  if (!q.data) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="mb-2 text-xs text-muted">{tr('Recent sign-ins')}</div>
      {q.data.length === 0 ? (
        <div className="text-[13px] text-muted">{tr('No sign-ins recorded yet.')}</div>
      ) : (
        <ul className="space-y-1.5">
          {q.data.slice(0, 5).map((s, i) => (
            <li key={i} className="flex items-center gap-2 text-[13px]">
              {s.device === 'computer' ? <Monitor className="size-3.5 shrink-0 text-amber-600" /> : <Smartphone className="size-3.5 shrink-0 text-emerald-600" />}
              <span className="font-medium text-ink">{s.device === 'computer' ? tr('Computer') : s.app ? tr('Phone app') : tr('Phone browser')}</span>
              <span className="truncate text-muted">· {s.ip ?? '—'}</span>
              <span className="ml-auto shrink-0 text-muted">{formatDate(new Date(s.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const MODES = [
  { value: 'office', label: tr('Office (inside a work site)') },
  { value: 'remote', label: tr('Remote / work from home') },
  { value: 'field', label: tr('Field work (anywhere, GPS recorded)') },
];

function EmployeeDrawer({ employee, onClose, onCreated }: { employee: Employee | null; onClose: () => void; onCreated: (e: Employee, password: string | null, promoted?: boolean) => void }) {
  const me = useTenantUser();
  const { can } = useAuth();
  const toast = useToast();
  const departments = useDepartments();
  const shifts = useShifts();
  const sites = useSites(can('settings.manage', 'checkin.control'));
  const full = useQuery({ queryKey: ['employee', employee?.id], enabled: !!employee, queryFn: () => api<{ data: Employee }>(`/employees/${employee!.id}`).then((r) => r.data) });
  const isManager = can('staff.manage');
  const [form, setForm] = useState({
    employee_code: '', name: '', email: '', phone: '', password: '', role: 'staff' as Role, department_id: '', position: '', shift_id: '', hire_date: '',
    status: 'active', language: 'en', allowed_modes: [] as string[], custom_modes: false, location_exempt: false, require_selfie: null as boolean | null, location_ids: [] as number[],
  });
  useEffect(() => {
    const e = full.data ?? employee;
    if (!e) return;
    setForm({
      employee_code: e.employee_code, name: e.name, email: e.email ?? '', phone: e.phone ?? '', password: '', role: e.role, department_id: e.department_id ? String(e.department_id) : '',
      position: e.position ?? '', shift_id: e.shift_id ? String(e.shift_id) : '', hire_date: e.hire_date ?? '', status: e.status, language: e.language,
      allowed_modes: e.attendance_rules.allowed_modes ?? [], custom_modes: !!e.attendance_rules.allowed_modes, location_exempt: !!e.attendance_rules.location_exempt,
      require_selfie: e.attendance_rules.require_selfie ?? null, location_ids: e.location_ids ?? [],
    });
  }, [full.data, employee]);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Changing unit, position, role, shift or status starts a new job period: ask when and why.
  const today = iso(new Date());
  const [effective, setEffective] = useState({ from: today, reason: '' });
  const original = full.data ?? employee;
  const jobChanged = !!original && (
    form.department_id !== (original.department_id ? String(original.department_id) : '') || form.position !== (original.position ?? '')
    || form.role !== original.role || form.shift_id !== (original.shift_id ? String(original.shift_id) : '') || form.status !== original.status
  );

  const payload = () => ({
    employee_code: form.employee_code, name: form.name, email: form.email || null, phone: form.phone || null, password: form.password || null, role: form.role,
    department_id: form.department_id ? Number(form.department_id) : null, position: form.position || null, shift_id: form.shift_id ? Number(form.shift_id) : null,
    hire_date: form.hire_date || null, status: form.status, language: form.language, location_ids: form.location_ids,
    attendance_rules: { allowed_modes: form.custom_modes ? form.allowed_modes : null, location_exempt: form.location_exempt, require_selfie: form.require_selfie },
    ...(employee && jobChanged ? { effective_from: effective.from || null, change_reason: effective.reason || null } : {}),
  });
  const save = useAction(
    () => (employee ? api<{ data: Employee; password?: string | null }>(`/employees/${employee.id}`, { method: 'PATCH', body: payload() }).then((r) => ({ data: r.data, password: r.password ?? null })) : api<{ data: Employee; password: string | null }>('/employees', { method: 'POST', body: payload() })),
    { invalidate: [['employees'], ['employee'], ['departments'], ['job-history'], ['audit-log']], success: employee ? tr('Changes saved.') : undefined, // Promoted from staff: the server made their first password, shown once.
      onSuccess: (r) => (employee ? (r.password ? onCreated(r.data, r.password, true) : onClose()) : onCreated(r.data, r.password)) },
  );
  const reset = useAction(() => api<{ password: string | null }>(`/employees/${employee!.id}/reset-password`, { method: 'POST' }), {
    onSuccess: (r) => {
      if (r.password) {
        navigator.clipboard?.writeText(r.password).catch(() => undefined);
        toast('success', <>New temporary password: <b className="font-mono">{r.password}</b> {tr('(copied)')}</>);
      }
    },
  });
  const remove = useAction(() => api(`/employees/${employee!.id}`, { method: 'DELETE', body: {} }), {
    success: tr('Removed from the staff list.'), invalidate: [['employees'], ['employee'], ['departments'], ['job-history'], ['audit-log'], ['dashboard']], onSuccess: onClose,
  });
  const err = (f: string) => fieldError(save.error, f);
  const qc = useQueryClient();
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const managedDepartments = isManager ? departments.data : departments.data?.filter((d) => d.head?.id === me.user.id);

  return (
    <Drawer
      open
      onClose={onClose}
      width={560}
      title={employee ? employee.name : tr('Add employee')}
      description={employee ? `${employee.employee_code} · ${employee.position ?? employee.role}` : tr('They can sign in to the mobile app straight away.')}
      footer={
        <>
          <div className="mr-auto flex gap-2">
            {/* Admins only: someone who left the company. Their history is kept; they can no longer sign in. */}
            {employee && isManager && employee.id !== me.user.id && employee.status === 'active' && <Button variant="ghost" className="text-red-600" icon={<UserMinus className="size-4" />} loading={remove.isPending} onClick={() => confirm(tr('Remove {name}? They left the company: they can no longer sign in, and their history is kept.', { name: employee.name })) && remove.mutate(undefined)}>{tr('Remove')}</Button>}
            {employee && employee.role !== 'staff' && (isManager || can('staff.create')) && <Button icon={<KeyRound className="size-4" />} loading={reset.isPending} onClick={() => confirm(`Reset ${employee.name}'s password? They will be signed out everywhere.`) && reset.mutate(undefined)}>{tr('Reset password')}</Button>}
          </div>
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{employee ? tr('Save changes') : tr('Create account')}</Button>
        </>
      }
    >
      <div className="space-y-6">
        {employee && (isManager || can('staff.create')) && (
          <PhotoPicker<{ data: Employee }>
            name={employee.name}
            src={avatar === undefined ? (original?.avatar_url ?? null) : avatar}
            endpoint={`/employees/${employee.id}/photo`}
            size={72}
            onSaved={(r) => { setAvatar(r.data.avatar_url); void qc.invalidateQueries({ queryKey: ['employees'] }); }}
          />
        )}
        {original && <ContactCard employee={original} />}
        {save.error && !Object.keys((save.error as { errors?: object }).errors ?? {}).length ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{errorText(save.error)}</div> : null}
        <section className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Full name')} error={err('name')}><Input value={form.name} onChange={(e) => set('name', e.target.value)} disabled={!!employee && !isManager} /></Field>
          <Field label={tr('Employee ID')} error={err('employee_code')} hint={tr('Used to sign in.')}><Input value={form.employee_code} onChange={(e) => set('employee_code', e.target.value)} disabled={!!employee && !isManager} placeholder="KH-0300" /></Field>
          <Field label={tr('Email')} error={err('email')}><Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} disabled={!!employee && !isManager} /></Field>
          <Field label={tr('Phone number')} error={err('phone')} hint={tr('Optional.')}><Input type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="012 345 678" /></Field>
          <Field label={tr('Department')} error={err('department_id')}>
            <Select value={form.department_id} onChange={(e) => set('department_id', e.target.value)} disabled={!!employee && !isManager}>
              <option value="">—</option>
              {managedDepartments?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label={tr('Position')}><Input value={form.position} onChange={(e) => set('position', e.target.value)} placeholder={tr('Sales Executive')} /></Field>
          <Field label={tr('Role')} hint={form.role === 'supervisor' ? tr('Heads approve requests for the departments they lead.') : undefined}>
            <Select value={form.role} onChange={(e) => set('role', e.target.value as Role)} disabled={!isManager}>
              <option value="staff">{tr('Staff')}</option>
              <option value="supervisor">{tr('Supervisor')}</option>
              <option value="admin">{tr('Admin')}</option>
            </Select>
          </Field>
          <Field label={tr('Working hours (shift)')} hint={tr('Empty = the department or company default.')}>
            <Select value={form.shift_id} onChange={(e) => set('shift_id', e.target.value)}>
              <option value="">{tr('Default')}</option>
              {shifts.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label={tr('Hire date')} hint={tr('Leave can renew on this anniversary.')}><Input type="date" value={form.hire_date} onChange={(e) => set('hire_date', e.target.value)} disabled={!!employee && !isManager} /></Field>
          <Field label={tr('App language')}>
            <Select value={form.language} onChange={(e) => set('language', e.target.value)} disabled={!!employee && !isManager}>
              <option value="en">{tr('English')}</option>
              <option value="km">{tr('ខ្មែរ (Khmer)')}</option>
            </Select>
          </Field>
          {!employee && <Field label={tr('Password')} hint={tr('Leave empty to generate a temporary one.')} error={err('password')} className="sm:col-span-2"><Input type="text" value={form.password} onChange={(e) => set('password', e.target.value)} placeholder={tr('Auto-generate')} /></Field>}
        </section>

        <section className="space-y-4 rounded-2xl border border-line p-4">
          <div className="text-[15px] font-semibold text-ink">{tr('Check-in rules')}</div>
          <Toggle checked={form.custom_modes} onChange={(v) => set('custom_modes', v)} label={tr('Custom work modes')} description={tr('Otherwise the company setting applies.')} />
          {form.custom_modes && (
            <div className="space-y-2 pl-1">
              {MODES.map((m) => <Checkbox key={m.value} label={m.label} checked={form.allowed_modes.includes(m.value)} onChange={(v) => set('allowed_modes', v ? [...form.allowed_modes, m.value] : form.allowed_modes.filter((x) => x !== m.value))} />)}
            </div>
          )}
          <Toggle checked={form.location_exempt} onChange={(v) => set('location_exempt', v)} label={tr('Can check in from anywhere')} description={tr('Skip the geofence and IP check (GPS is still recorded).')} />
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-ink">{tr('Selfie on check-in')}</div>
              <div className="mt-0.5 text-[13px] text-muted">{tr('Overrides the company setting.')}</div>
            </div>
            <Select value={form.require_selfie === null ? '' : form.require_selfie ? '1' : '0'} onChange={(e) => set('require_selfie', e.target.value === '' ? null : e.target.value === '1')} className="w-40">
              <option value="">{tr('Company default')}</option>
              <option value="1">{tr('Required')}</option>
              <option value="0">{tr('Not required')}</option>
            </Select>
          </div>
          {sites.data && sites.data.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-semibold text-ink">{tr('Work sites')}</div>
              <div className="flex flex-wrap gap-2">
                {sites.data.map((s) => {
                  const on = form.location_ids.includes(s.id);
                  return (
                    <button key={s.id} type="button" onClick={() => set('location_ids', on ? form.location_ids.filter((x) => x !== s.id) : [...form.location_ids, s.id])} className={cx('h-8 rounded-lg border px-3 text-[13px] font-medium transition', on ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-line-strong text-ink-2 hover:bg-subtle')}>
                      {s.name}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 text-xs text-muted">None selected = the department's sites (or any company site).</div>
            </div>
          )}
        </section>

        {employee && isManager && (
          <section className="rounded-2xl border border-line p-4">
            <Toggle checked={form.status === 'active'} onChange={(v) => set('status', v ? 'active' : 'inactive')} label={tr('Account active')} description={tr("Inactive accounts can't sign in and don't count towards your plan. History is kept.")} />
          </section>
        )}

        {employee && jobChanged && (
          <section className="grid gap-4 rounded-2xl border border-brand-500/40 bg-brand-50/40 p-4 sm:grid-cols-2 dark:bg-brand-500/5">
            <div className="sm:col-span-2">
              <div className="text-[15px] font-semibold text-ink">{tr('This is a job change')}</div>
              <div className="mt-0.5 text-[13px] text-muted">{tr('Unit, position, role, shift or status changed. It starts a new period in the job history.')}</div>
            </div>
            <Field label={tr('Takes effect on')} error={err('effective_from')}><Input type="date" max={today} value={effective.from} onChange={(e) => setEffective({ ...effective, from: e.target.value })} /></Field>
            <Field label={tr('Reason')} error={err('change_reason')}><Input value={effective.reason} maxLength={255} onChange={(e) => setEffective({ ...effective, reason: e.target.value })} placeholder={tr('e.g. Promotion')} /></Field>
          </section>
        )}

        {employee && (
          <section className="space-y-3 rounded-2xl border border-line p-4">
            <div className="text-[15px] font-semibold text-ink">{tr('Job history')}</div>
            <JobHistory userId={employee.id} />
          </section>
        )}
        {employee && can('settings.manage') && (
          <section className="space-y-3 rounded-2xl border border-line p-4">
            <div className="text-[15px] font-semibold text-ink">{tr('Changes to this record')}</div>
            <RecordChanges userId={employee.id} timeZone={me.tenant.timezone} />
          </section>
        )}
      </div>
    </Drawer>
  );
}

function InviteModal({ employee, password, promoted, onClose }: { employee: Employee | null; password: string | null; promoted?: boolean; onClose: () => void }) {
  const toast = useToast();
  const me = useTenantUser();
  // A shown code lasts 15 minutes; asking again each minute swaps in a new one when it runs out.
  const invite = useQuery({ queryKey: ['invite', employee?.id], enabled: !!employee, staleTime: 0, gcTime: 0, refetchInterval: 60_000, queryFn: () => api<{ payload: string; link?: string; company: string; employee_code: string }>(`/employees/${employee!.id}/invite`) });
  if (!employee) return null;
  // Staff have no password: they sign in only with this QR code.
  const qrOnly = employee.role === 'staff';
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast('success', tr('Copied.')));
  const message = `Hi ${employee.name.split(' ')[0]}, install KHCOLO Atten and sign in with\nCompany: ${me.tenant.code}\nEmployee ID: ${employee.employee_code}${password ? `\nTemporary password: ${password}` : ''}`;
  return (
    <Modal open onClose={onClose} title={password !== null ? (promoted ? tr('Password created') : tr('Account created 🎉')) : tr('Connect the mobile app')} description={`${employee.name} · ${employee.employee_code}`} width={460}
      footer={<>{!qrOnly && <Button icon={<Copy className="size-4" />} onClick={() => copy(message)}>{tr('Copy sign-in message')}</Button>}<Button variant="primary" onClick={onClose}>{tr('Done')}</Button></>}>
      <div className="flex flex-col items-center">
        <div className="rounded-2xl border border-line bg-white p-4 shadow-card">
          {invite.data ? <QRCodeSVG value={invite.data.link ?? invite.data.payload} size={196} level="M" /> : <div className="size-[196px] animate-pulse rounded-lg bg-subtle" />}
        </div>
        {/* Staff sign in only with this code: show it alone, with nothing under it. */}
        {!qrOnly && (
          <>
            <p className="mt-4 max-w-xs text-center text-sm text-muted">{tr('Ask them to point their phone camera here, or tap')} <b className="text-ink">{tr('Scan sign-in QR')}</b> {tr('in the app. They are signed in at once, with nothing to type.')}</p>
            <p className="mt-1 max-w-xs text-center text-xs text-muted">{tr('The code works once, within 15 minutes.')}</p>
            <div className="mt-5 w-full space-y-2 rounded-2xl border border-line bg-subtle p-4 text-sm">
              <Row label={tr('Company code')} value={me.tenant.code} />
              <Row label={tr('Employee ID')} value={employee.employee_code} />
              {password && <Row label={tr('Temporary password')} value={password} mono onCopy={() => copy(password)} />}
            </div>
            {password && <p className="mt-3 text-center text-xs text-muted">{tr("This password is shown once. They'll be asked to change it on first sign-in.")}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function Row({ label, value, mono, onCopy }: { label: string; value: string; mono?: boolean; onCopy?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className={cx('flex items-center gap-2 font-semibold text-ink', mono && 'font-mono')}>
        {value}
        {onCopy && <button onClick={onCopy} className="text-muted hover:text-ink" aria-label={tr('Copy')}><Copy className="size-3.5" /></button>}
      </span>
    </div>
  );
}

