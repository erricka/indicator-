import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Copy, KeyRound, PauseCircle, PlayCircle, RotateCcw, Save, Search, UserCog, UserPlus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '@/lib/auth';
import { AuditList, type AuditEntry } from '@/components/AuditTrail';
import { Avatar, Button, Card, Chip, cx, Field, Input, KeyValue, Modal, PageHeader, Section, Select, Skeleton, Tabs, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { fieldError, useAction, useDebounced } from '@/lib/hooks';
import type { Paged, Tenant } from '@/lib/types';
import { companyLoginUrl, PLANS, tenantTone } from './Tenants';
import { tr } from '@/lib/i18n';

type Admin = { id: number; employee_code: string; name: string; email: string | null };
type Detail = { data: Tenant; stats: { employees: number; active_employees: number; admins: Admin[] } };
type AdminResult = { admin: Admin & { role: string }; password: string | null };
type Person = { id: number; employee_code: string; name: string; role: string; position: string | null; department: string | null };
const ROLE_LABEL: Record<string, string> = { supervisor: 'Supervisor', staff: 'Staff' };

export function TenantDetailPage() {
  const { id } = useParams();
  const { platformCan } = useAuth();
  const canEdit = platformCan('tenants.update');
  const q = useQuery({ queryKey: ['tenant', id], queryFn: () => api<Detail>(`/central/tenants/${id}`) });
  const [f, setF] = useState({ name: '', contact_name: '', contact_email: '', plan: '', max_employees: '', max_admins: 3, expires_at: '', timezone: '' });
  const [reset, setReset] = useState<{ name: string; code: string; password: string } | null>(null);
  const activity = useQuery({ enabled: platformCan('audit.view'), queryKey: ['tenant-activity', id], queryFn: () => api<Paged<AuditEntry>>('/central/audit-log', { query: { tenant_id: id, per_page: 30 } }).then((r) => r.data) });
  useEffect(() => {
    const t = q.data?.data;
    if (t) setF({ name: t.name, contact_name: t.contact_name ?? '', contact_email: t.contact_email ?? '', plan: t.plan ?? '', max_employees: t.max_employees ? String(t.max_employees) : '', max_admins: t.max_admins, expires_at: t.expires_at ?? '', timezone: t.timezone });
  }, [q.data]);
  const save = useAction(() => api(`/central/tenants/${id}`, { method: 'PATCH', body: { ...f, max_employees: f.max_employees ? Number(f.max_employees) : null, expires_at: f.expires_at || null, plan: f.plan || null, contact_email: f.contact_email || null } }), { success: tr('Company updated.'), invalidate: [['tenant', id], ['tenants'], ['tenant-activity', id]] });
  const toggle = useAction((suspend: boolean) => api(`/central/tenants/${id}/${suspend ? 'suspend' : 'activate'}`, { method: 'POST' }), { success: tr('Status changed.'), invalidate: [['tenant', id], ['tenants'], ['tenant-activity', id]] });
  const resetPw = useAction((admin: { id: number; name: string; employee_code: string }) => api<{ admin: { name: string; employee_code: string }; password: string }>(`/central/tenants/${id}/reset-admin-password`, { method: 'POST', body: { user_id: admin.id } }), {
    invalidate: [['tenant-activity', id]],
    onSuccess: (r) => setReset({ name: r.admin.name, code: r.admin.employee_code, password: r.password }),
  });

  const [wipe, setWipe] = useState(false);
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<Admin | null>(null);
  const [trimming, setTrimming] = useState(false);
  const toast = useToast();
  const showPassword = (r: AdminResult) => r.password && setReset({ name: r.admin.name, code: r.admin.employee_code, password: r.password });

  if (!q.data) return <div className="p-8"><Skeleton className="h-40" /></div>;
  const t = q.data.data;
  const s = tenantTone(t);
  const st = q.data.stats;

  return (
    <div className="mx-auto max-w-[1200px] pb-10">
      <div className="px-4 pt-5 sm:px-6"><Link to="/platform" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"><ArrowLeft className="size-4" /> {tr('Companies')}</Link></div>
      <PageHeader title={<span className="flex items-center gap-3">{t.name} <Chip tone={s.tone}>{s.label}</Chip></span>} subtitle={<>Company code <b className="font-mono text-ink-2">{t.code}</b> · created {fmt.ago(t.created_at)}</>}
        actions={!canEdit ? null : t.status === 'suspended' ? <Button variant="success" icon={<PlayCircle className="size-4" />} loading={toggle.isPending} onClick={() => toggle.mutate(false)}>{tr('Re-activate')}</Button> : <Button icon={<PauseCircle className="size-4" />} loading={toggle.isPending} onClick={() => confirm(`Suspend ${t.name}? Nobody in the company can sign in until you re-activate it.`) && toggle.mutate(true)}>{tr('Suspend')}</Button>} />
      <div className="grid grid-cols-1 gap-4 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Section title={tr('Company & subscription')} actions={canEdit && <Button size="sm" variant="primary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => (f.max_admins < st.admins.length ? setTrimming(true) : save.mutate(undefined))}>{tr('Save')}</Button>}>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label={tr('Name')} error={fieldError(save.error, 'name')} className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label={tr('Contact person')}><Input value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
            <Field label={tr('Contact email')} error={fieldError(save.error, 'contact_email')}><Input value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} /></Field>
            <Field label={tr('Plan')}><Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}><option value="">—</option>{PLANS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
            <Field label={tr('Paid until')} hint={tr('Sign-in is blocked after this date.')}><Input type="date" value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></Field>
            <Field label={tr('Max employees')}><Input type="number" value={f.max_employees} onChange={(e) => setF({ ...f, max_employees: e.target.value })} placeholder={tr('Unlimited')} /></Field>
            <Field label={tr('Admin seats')} error={fieldError(save.error, 'max_admins')}
              hint={f.max_admins < st.admins.length ? tr('{count} admins now. When you save, you pick who changes back to non-admin.', { count: st.admins.length }) : undefined}>
              <Input type="number" min={1} max={20} value={f.max_admins} onChange={(e) => setF({ ...f, max_admins: Number(e.target.value) })} />
            </Field>
          </div>
        </Section>
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Users className="size-4" /> {tr('Usage')}</div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-line p-3"><div className="text-2xl font-semibold text-ink">{st.active_employees}</div><div className="text-xs text-muted">Active staff{t.max_employees ? ` / ${t.max_employees}` : ''}</div></div>
              <div className="rounded-xl border border-line p-3"><div className="text-2xl font-semibold text-ink">{st.admins.length}</div><div className="text-xs text-muted">Admins / {t.max_admins}</div></div>
            </div>
            <div className="mt-4"><KeyValue items={[[tr('Timezone'), t.timezone], [tr('Country'), t.country_code], [tr('Expires'), t.expires_at ?? tr('Never')]]} /></div>
            <div className="mt-4 rounded-xl border border-line bg-subtle p-3">
              <div className="text-xs font-semibold text-muted">{tr('Company sign-in link')}</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{companyLoginUrl(t.code)}</code>
                <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => navigator.clipboard?.writeText(companyLoginUrl(t.code)).then(() => toast('success', tr('Copied.')))}>{tr('Copy')}</Button>
              </div>
            </div>
          </Card>
          <Card className="overflow-hidden">
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-ink">{tr('Admin accounts')}</div>
                <div className="text-xs text-muted">{st.admins.length} / {t.max_admins} {tr('seats used')}</div>
              </div>
              {canEdit && <Button size="sm" variant="primary" icon={<UserPlus className="size-3.5" />} disabled={st.admins.length >= t.max_admins} title={st.admins.length >= t.max_admins ? tr('All admin seats are in use. Raise "Admin seats" first.') : undefined} onClick={() => setAdding(true)}>{tr('Add admin')}</Button>}
            </div>
            {canEdit && st.admins.length >= t.max_admins && <div className="border-b border-line bg-amber-50 px-5 py-2.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{tr('All admin seats are in use. Raise "Admin seats" and save to add another admin.')}</div>}
            <div className="divide-y divide-line">
              {st.admins.map((a) => (
                <div key={a.id} className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={a.name} size={34} />
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-ink">{a.name}</div><div className="truncate text-xs text-muted">{a.employee_code}{a.email ? ` · ${a.email}` : ''}</div></div>
                  </div>
                  {(canEdit || platformCan('tenants.admin_passwords')) && <div className="mt-2 flex gap-2 pl-[46px]">
                    {platformCan('tenants.admin_passwords') && <Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={() => confirm(`Reset ${a.name}'s password?`) && resetPw.mutate(a)}>{tr('Reset password')}</Button>}
                    {canEdit && <Button size="sm" icon={<UserCog className="size-3.5" />} onClick={() => setChanging(a)}>{tr('Change role')}</Button>}
                  </div>}
                </div>
              ))}
              {st.admins.length === 0 && <div className="px-5 py-4 text-sm text-muted">{tr('No admin yet. Add one so the company can sign in.')}</div>}
            </div>
          </Card>
        </div>
      </div>
      {platformCan('tenants.reset_data') && <div className="px-4 pt-4 sm:px-6">
        <Card className="flex flex-wrap items-center gap-4 border-red-200 p-5 dark:border-red-500/30">
          <span className="grid size-10 place-items-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10"><AlertTriangle className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">{tr('Reset company data')}</div>
            <div className="text-sm text-muted">{tr('Clear attendance records, or return the company to a fresh start. This cannot be undone.')}</div>
          </div>
          <Button variant="danger" icon={<RotateCcw className="size-4" />} onClick={() => setWipe(true)}>{tr('Reset data…')}</Button>
        </Card>
      </div>}
      {platformCan('audit.view') && <div className="px-4 pt-4 sm:px-6">
        <Section title={tr('Activity')} description={tr('What platform owners changed for this company.')}>
          <AuditList entries={activity.data ?? []} />
        </Section>
      </div>}
      <AddAdminModal open={adding} tenantId={String(id)} onClose={() => setAdding(false)} onDone={showPassword} />
      <TrimAdminsModal open={trimming} tenantId={String(id)} admins={st.admins} seats={f.max_admins} onClose={() => setTrimming(false)} onDone={() => { setTrimming(false); save.mutate(undefined); }} />
      <ChangeAdminModal admin={changing} tenantId={String(id)} onlyAdmin={st.admins.length <= 1} onClose={() => setChanging(null)} />
      <ResetDataModal open={wipe} tenantId={String(id)} code={t.code} name={t.name} onClose={() => setWipe(false)} />
      <Modal open={!!reset} onClose={() => setReset(null)} title={tr('Temporary password')} description={reset ? `${reset.name} · ${reset.code}` : ''} footer={<Button variant="primary" onClick={() => setReset(null)}>{tr('Done')}</Button>}>
        <div className="rounded-2xl border border-line bg-subtle p-5 text-center font-mono text-2xl font-semibold tracking-wider text-ink">{reset?.password}</div>
        <p className="mt-3 text-center text-sm text-muted">Share it securely. They must choose a new password at sign-in; their other sessions were signed out.</p>
      </Modal>
    </div>
  );
}

/**
 * Adds a company admin: someone already in the company (they keep their history),
 * or a brand-new account. A generated password is shown once afterwards.
 */
function AddAdminModal({ open, tenantId, onClose, onDone }: { open: boolean; tenantId: string; onClose: () => void; onDone: (r: AdminResult) => void }) {
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Person | null>(null);
  const [f, setF] = useState({ name: '', employee_code: '', email: '', password: '' });
  const term = useDebounced(search);
  const people = useQuery({ enabled: open && mode === 'existing', queryKey: ['tenant-people', tenantId, term], queryFn: () => api<{ data: Person[] }>(`/central/tenants/${tenantId}/people`, { query: { search: term || undefined } }).then((r) => r.data) });
  const close = () => { setMode('existing'); setSearch(''); setPicked(null); setF({ name: '', employee_code: '', email: '', password: '' }); onClose(); };
  const add = useAction(() => api<AdminResult>(`/central/tenants/${tenantId}/admins`, {
    method: 'POST',
    body: mode === 'existing' ? { user_id: picked?.id } : { name: f.name, employee_code: f.employee_code, email: f.email || null, password: f.password || null },
  }), {
    success: (r) => `${r.admin.name} ${tr('is now an admin.')}`,
    invalidate: [['tenant', tenantId], ['tenant-people', tenantId], ['tenant-activity', tenantId]],
    onSuccess: (r) => { close(); onDone(r); },
  });
  const ready = mode === 'existing' ? !!picked : !!f.name.trim() && !!f.employee_code.trim();
  return (
    <Modal open={open} onClose={close} title={tr('Add admin')} description={tr('Admins run the whole company: staff, schedules, leave, reports and settings.')}
      footer={<><Button onClick={close}>{tr('Cancel')}</Button><Button variant="primary" icon={<UserPlus className="size-4" />} disabled={!ready} loading={add.isPending} onClick={() => add.mutate(undefined)}>{mode === 'existing' ? tr('Make admin') : tr('Create admin')}</Button></>}>
      <Tabs value={mode} onChange={(v) => setMode(v)} items={[{ value: 'existing', label: tr('Someone in the company') }, { value: 'new', label: tr('New account') }]} />
      {mode === 'existing' ? (
        <div className="mt-4">
          <Input icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search by name or ID')} autoComplete="off" />
          <div className="mt-3 max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line" role="radiogroup" aria-label={tr('Who to make admin')}>
            {people.isLoading && <div className="p-4"><Skeleton className="h-10" /></div>}
            {people.data?.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={picked?.id === p.id} onClick={() => setPicked(p)}
                className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left transition', picked?.id === p.id ? 'bg-brand-50 dark:bg-brand-500/10' : 'hover:bg-subtle')}>
                <Avatar name={p.name} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{p.name}</div>
                  <div className="truncate text-xs text-muted">{p.employee_code}{p.department ? ` · ${p.department}` : ''}{p.position ? ` · ${p.position}` : ''}</div>
                </div>
                <Chip tone={p.role === 'supervisor' ? 'blue' : 'gray'}>{tr(ROLE_LABEL[p.role] ?? p.role)}</Chip>
              </button>
            ))}
            {people.data?.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted">{tr('Nobody found.')}</div>}
          </div>
          {picked?.role === 'staff' && <p className="mt-3 text-[13px] text-muted">{tr('Staff sign in with a QR code, so a temporary password is made for them. You will see it once.')}</p>}
          {picked?.role === 'supervisor' && <p className="mt-3 text-[13px] text-muted">{tr('They keep their password and see the admin screens next time they sign in.')}</p>}
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={tr('Full name')} error={fieldError(add.error, 'name')} className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={tr('Employee ID')} hint={tr('They sign in with this.')} error={fieldError(add.error, 'employee_code')}><Input value={f.employee_code} onChange={(e) => setF({ ...f, employee_code: e.target.value })} autoCapitalize="characters" autoComplete="off" /></Field>
          <Field label={tr('Email')} hint={tr('Optional.')} error={fieldError(add.error, 'email')}><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label={tr('Password')} hint={tr('Optional. Leave empty and one is made for you.')} error={fieldError(add.error, 'password')} className="sm:col-span-2"><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
          <p className="text-[13px] text-muted sm:col-span-2">{tr('They must choose a new password the first time they sign in.')}</p>
        </div>
      )}
    </Modal>
  );
}

const CHANGES = [
  { value: 'supervisor' as const, short: tr('Supervisor'), title: tr('Make supervisor'), body: tr('They keep their account and password, and manage only the units they head.') },
  { value: 'staff' as const, short: tr('Staff'), title: tr('Make staff'), body: tr('They keep their account and sign in to check in and out and see their own records.') },
  { value: 'remove' as const, short: tr('Removed'), title: tr('Remove from the company'), body: tr('They can no longer sign in. Their attendance history is kept.') },
];

/** An admin goes back to supervisor or staff, or is removed. The last admin stays. */
function ChangeAdminModal({ admin, tenantId, onlyAdmin, onClose }: { admin: Admin | null; tenantId: string; onlyAdmin: boolean; onClose: () => void }) {
  const [role, setRole] = useState<(typeof CHANGES)[number]['value']>('supervisor');
  const close = () => { setRole('supervisor'); onClose(); };
  const run = useAction(() => api(`/central/tenants/${tenantId}/admins/${admin?.id}`, { method: 'PATCH', body: { role } }), {
    success: role === 'remove' ? tr('Admin removed.') : tr('Role changed.'),
    invalidate: [['tenant', tenantId], ['tenant-people', tenantId], ['tenant-activity', tenantId]], onSuccess: close,
  });
  return (
    <Modal open={!!admin} onClose={close} title={tr('Change admin')} description={admin ? `${admin.name} · ${admin.employee_code}` : ''}
      footer={<><Button onClick={close}>{tr('Cancel')}</Button><Button variant={role === 'remove' ? 'danger' : 'primary'} disabled={onlyAdmin} loading={run.isPending} onClick={() => run.mutate(undefined)}>{CHANGES.find((c) => c.value === role)?.title}</Button></>}>
      {onlyAdmin && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{tr('This is the company\'s only admin. Add another admin first.')}</div>}
      <div className="space-y-3" role="radiogroup" aria-label={tr('New role')}>
        {CHANGES.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={role === o.value} disabled={onlyAdmin} onClick={() => setRole(o.value)}
            className={cx('w-full rounded-2xl border p-4 text-left transition disabled:opacity-50', role === o.value ? (o.value === 'remove' ? 'border-red-500 ring-4 ring-red-500/10' : 'border-brand-500 ring-4 ring-brand-500/10') : 'border-line hover:border-line-strong')}>
            <div className="font-semibold text-ink">{o.title}</div>
            <div className="mt-1 text-[13px] text-muted">{o.body}</div>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-muted">{role === 'remove' ? tr('They are signed out everywhere.') : tr('They stay signed in: their screens switch to the new role within a few seconds.')}</p>
    </Modal>
  );
}

/**
 * Fewer admin seats than admins: every admin account is listed, and the owner picks
 * who stops being an admin (and what they become) before the new seat count is saved.
 */
function TrimAdminsModal({ open, tenantId, admins, seats, onClose, onDone }: { open: boolean; tenantId: string; admins: Admin[]; seats: number; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [role, setRole] = useState<'supervisor' | 'staff'>('supervisor');
  const need = Math.max(0, admins.length - Math.max(1, seats));
  const close = () => { setPicked([]); setRole('supervisor'); onClose(); };
  const toggle = (adminId: number) => setPicked((p) => (p.includes(adminId) ? p.filter((x) => x !== adminId) : [...p, adminId]));
  const run = useAction(async () => {
    for (const adminId of picked) await api(`/central/tenants/${tenantId}/admins/${adminId}`, { method: 'PATCH', body: { role } });
  }, {
    invalidate: [['tenant', tenantId], ['tenant-people', tenantId], ['tenant-activity', tenantId]],
    onSuccess: () => { setPicked([]); setRole('supervisor'); onDone(); },
  });
  const short = picked.length < need;
  return (
    <Modal open={open} onClose={close} title={tr('Which admins change back to non-admin?')}
      description={tr('{count} admins for {seats} seats: tick {need}.', { count: admins.length, seats, need })}
      footer={<><Button onClick={close}>{tr('Cancel')}</Button><Button variant="primary" disabled={short || picked.length >= admins.length} loading={run.isPending} onClick={() => run.mutate(undefined)}>{tr('Change and save')}</Button></>}>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line" role="group" aria-label={tr('Admin accounts')}>
        {admins.map((a) => {
          const on = picked.includes(a.id);
          return (
            <button key={a.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(a.id)}
              className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left transition', on ? 'bg-brand-50 dark:bg-brand-500/10' : 'hover:bg-subtle')}>
              <span className={cx('grid size-5 shrink-0 place-items-center rounded-md border-2 text-[11px] font-bold', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-line-strong')}>{on ? '✓' : ''}</span>
              <Avatar name={a.name} size={30} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-ink">{a.name}</div>
                <div className="truncate text-xs text-muted">{a.employee_code}{a.email ? ` · ${a.email}` : ''}</div>
              </div>
              {on && <Chip tone="amber">{tr('Non-admin')}</Chip>}
            </button>
          );
        })}
      </div>
      <div className="mt-4 text-xs font-semibold text-muted">{tr('They become')}</div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={tr('They become')}>
        {CHANGES.filter((o) => o.value !== 'remove').map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={role === o.value} onClick={() => setRole(o.value as 'supervisor' | 'staff')}
            className={cx('rounded-xl border px-3 py-2.5 text-left text-sm font-semibold text-ink transition', role === o.value ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line hover:border-line-strong')}>
            {o.short}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-muted">{CHANGES.find((c) => c.value === role)?.body} {tr('They stay signed in: their screens switch to the new role within a few seconds.')}</p>
      {short && <p className="mt-2 text-[13px] font-medium text-amber-700 dark:text-amber-300">{tr('Tick {n} more.', { n: need - picked.length })}</p>}
    </Modal>
  );
}

const SCOPES = [
  {
    value: 'attendance' as const, title: tr('Attendance only'),
    body: tr('Deletes check-ins, leave, missed-punch and overtime requests, notifications and uploaded selfies and documents. Leave balances start again in full. Employees, units, sites, shifts, holidays and settings stay.'),
  },
  {
    value: 'everything' as const, title: tr('Everything'),
    body: tr('Back to a brand-new company: all employees, units, sites, shifts, holidays, settings and records are deleted. Only the admin accounts stay, with the same ID and password.'),
  },
];

/** Wipes a company's data after the platform owner types the company code. */
function ResetDataModal({ open, tenantId, code, name, onClose }: { open: boolean; tenantId: string; code: string; name: string; onClose: () => void }) {
  const [scope, setScope] = useState<'attendance' | 'everything'>('attendance');
  const [typed, setTyped] = useState('');
  const close = () => { setTyped(''); setScope('attendance'); onClose(); };
  const run = useAction(() => api(`/central/tenants/${tenantId}/reset-data`, { method: 'POST', body: { scope, confirm: typed.trim() } }), {
    success: tr('Company data reset.'), invalidate: [['tenant', tenantId], ['tenants'], ['tenant-activity', tenantId], ['monitoring']], onSuccess: close,
  });
  return (
    <Modal open={open} onClose={close} title={tr('Reset company data')} description={`${name} · ${code}`}
      footer={<><Button onClick={close}>{tr('Cancel')}</Button><Button variant="danger" icon={<RotateCcw className="size-4" />} disabled={typed.trim() !== code} loading={run.isPending} onClick={() => run.mutate(undefined)}>{scope === 'everything' ? tr('Reset everything') : tr('Clear attendance')}</Button></>}>
      <div className="space-y-3" role="radiogroup" aria-label={tr('What to reset')}>
        {SCOPES.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={scope === o.value} onClick={() => setScope(o.value)}
            className={cx('w-full rounded-2xl border p-4 text-left transition', scope === o.value ? 'border-red-500 ring-4 ring-red-500/10' : 'border-line hover:border-line-strong')}>
            <div className="font-semibold text-ink">{o.title}</div>
            <div className="mt-1 text-[13px] text-muted">{o.body}</div>
          </button>
        ))}
      </div>
      <Field className="mt-5" label={<>{tr('Type the company code to confirm:')} <b className="font-mono text-ink">{code}</b></>} error={fieldError(run.error, 'confirm')}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="none" autoComplete="off" placeholder={code} />
      </Field>
      <p className="mt-3 text-[13px] font-medium text-red-600">{tr('This cannot be undone.')}</p>
    </Modal>
  );
}
