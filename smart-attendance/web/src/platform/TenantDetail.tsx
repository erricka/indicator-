import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Copy, KeyRound, PauseCircle, PlayCircle, RotateCcw, Save, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '@/lib/auth';
import { AuditList, type AuditEntry } from '@/components/AuditTrail';
import { Avatar, Button, Card, Chip, cx, Field, Input, KeyValue, Modal, PageHeader, Section, Select, Skeleton, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import type { Paged, Tenant } from '@/lib/types';
import { companyLoginUrl, PLANS, tenantTone } from './Tenants';
import { tr } from '@/lib/i18n';

type Detail = { data: Tenant; stats: { employees: number; active_employees: number; admins: { id: number; employee_code: string; name: string; email: string | null }[] } };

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
  const toast = useToast();

  if (!q.data) return <div className="p-8"><Skeleton className="h-40" /></div>;
  const t = q.data.data;
  const s = tenantTone(t);
  const st = q.data.stats;

  return (
    <div className="mx-auto max-w-[1200px] pb-10">
      <div className="px-4 pt-5 sm:px-6"><Link to="/platform" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"><ArrowLeft className="size-4" /> {tr('Companies')}</Link></div>
      <PageHeader title={<span className="flex items-center gap-3">{t.name} <Chip tone={s.tone}>{s.label}</Chip></span>} subtitle={<>Company code <b className="font-mono text-ink-2">{t.code}</b> · created {fmt.ago(t.created_at)}</>}
        actions={!canEdit ? null : t.status === 'suspended' ? <Button variant="success" icon={<PlayCircle className="size-4" />} loading={toggle.isPending} onClick={() => toggle.mutate(false)}>{tr('Re-activate')}</Button> : <Button icon={<PauseCircle className="size-4" />} loading={toggle.isPending} onClick={() => confirm(`Suspend ${t.name}? Nobody in the company can sign in until you re-activate it.`) && toggle.mutate(true)}>{tr('Suspend')}</Button>} />
      <div className="grid gap-4 px-4 sm:px-6 lg:grid-cols-[1fr_360px]">
        <Section title={tr('Company & subscription')} actions={canEdit && <Button size="sm" variant="primary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button>}>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label={tr('Name')} error={fieldError(save.error, 'name')} className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label={tr('Contact person')}><Input value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
            <Field label={tr('Contact email')} error={fieldError(save.error, 'contact_email')}><Input value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} /></Field>
            <Field label={tr('Plan')}><Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}><option value="">—</option>{PLANS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
            <Field label={tr('Paid until')} hint={tr('Sign-in is blocked after this date.')}><Input type="date" value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></Field>
            <Field label={tr('Max employees')}><Input type="number" value={f.max_employees} onChange={(e) => setF({ ...f, max_employees: e.target.value })} placeholder={tr('Unlimited')} /></Field>
            <Field label={tr('Admin seats')}><Input type="number" min={1} max={20} value={f.max_admins} onChange={(e) => setF({ ...f, max_admins: Number(e.target.value) })} /></Field>
          </div>
        </Section>
        <div className="space-y-4">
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
            <div className="border-b border-line px-5 py-4 text-[15px] font-semibold text-ink">{tr('Admin accounts')}</div>
            <div className="divide-y divide-line">
              {st.admins.map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={a.name} size={34} />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-ink">{a.name}</div><div className="text-xs text-muted">{a.employee_code}{a.email ? ` · ${a.email}` : ''}</div></div>
                  {platformCan('tenants.admin_passwords') && <Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={() => confirm(`Reset ${a.name}'s password?`) && resetPw.mutate(a)}>{tr('Reset')}</Button>}
                </div>
              ))}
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
      <ResetDataModal open={wipe} tenantId={String(id)} code={t.code} name={t.name} onClose={() => setWipe(false)} />
      <Modal open={!!reset} onClose={() => setReset(null)} title={tr('Temporary password')} description={reset ? `${reset.name} · ${reset.code}` : ''} footer={<Button variant="primary" onClick={() => setReset(null)}>{tr('Done')}</Button>}>
        <div className="rounded-2xl border border-line bg-subtle p-5 text-center font-mono text-2xl font-semibold tracking-wider text-ink">{reset?.password}</div>
        <p className="mt-3 text-center text-sm text-muted">Share it securely. They must choose a new password at sign-in; their other sessions were signed out.</p>
      </Modal>
    </div>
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
