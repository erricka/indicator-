import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Building2, CheckCircle2, Copy, Database, PauseCircle, Plus, Search, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Avatar, Button, Card, Chip, cx, Drawer, Empty, Field, Input, PageHeader, Select, StatCard, Tabs, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { fieldError, useAction, useDebounced } from '@/lib/hooks';
import type { Tenant } from '@/lib/types';

export const PLANS = [
  { value: 'starter', label: 'Starter', employees: 25 },
  { value: 'business', label: 'Business', employees: 100 },
  { value: 'enterprise', label: 'Enterprise', employees: null },
];

export function tenantTone(t: Tenant) {
  if (t.expired) return { tone: 'red' as const, label: 'Expired' };
  if (t.status === 'suspended') return { tone: 'amber' as const, label: 'Suspended' };
  if (t.status === 'provisioning') return { tone: 'blue' as const, label: 'Setting up' };
  return { tone: 'green' as const, label: 'Active' };
}

export function TenantsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const term = useDebounced(search);
  const list = useQuery({ queryKey: ['tenants', term, status], queryFn: () => api<{ data: Tenant[]; meta: { total: number } }>('/central/tenants', { query: { search: term, status, per_page: 100 } }), placeholderData: (p) => p });
  const all = useQuery({ queryKey: ['tenants', 'all'], queryFn: () => api<{ data: Tenant[] }>('/central/tenants', { query: { per_page: 500 } }).then((r) => r.data) });
  const soon = (all.data ?? []).filter((t) => t.expires_at && !t.expired && new Date(t.expires_at).getTime() - Date.now() < 30 * 86400_000).length;

  return (
    <div className="mx-auto max-w-[1400px] pb-10">
      <PageHeader title="Companies" subtitle="Every customer runs in its own database. Sign a new company up and it's ready in seconds with 3 admin accounts."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New company</Button>} />
      <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 xl:grid-cols-4">
        <StatCard icon={<Building2 className="size-[18px]" />} label="Companies" value={all.data?.length ?? '—'} caption="Tenants on the platform" />
        <StatCard icon={<CheckCircle2 className="size-[18px]" />} label="Active" value={all.data?.filter((t) => t.status === 'active' && !t.expired).length ?? '—'} caption="Can sign in" tone="#10b981" />
        <StatCard icon={<PauseCircle className="size-[18px]" />} label="Suspended" value={all.data?.filter((t) => t.status === 'suspended').length ?? '—'} caption="Access blocked" tone="#f59e0b" />
        <StatCard icon={<AlarmClock className="size-[18px]" />} label="Renewals" value={soon} caption="Expire within 30 days" tone="#ef4444" />
      </div>
      <div className="flex flex-wrap items-center gap-3 px-4 pt-6 pb-4 sm:px-6">
        <Tabs value={status} onChange={setStatus} items={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]} />
        <Input icon={<Search className="size-4" />} placeholder="Search name or code" value={search} onChange={(e) => setSearch(e.target.value)} className="ml-auto w-64" />
      </div>
      <Card className="mx-4 overflow-hidden sm:mx-6">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-subtle text-[13px] text-ink-2"><tr>{['Company', 'Code', 'Plan', 'Seats', 'Status', 'Expires', 'Created'].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {list.data?.data.map((t) => {
                const s = tenantTone(t);
                return (
                  <tr key={t.id} onClick={() => navigate(`/platform/tenants/${t.id}`)} className="cursor-pointer border-t border-line hover:bg-subtle/50">
                    <td className="px-5 py-3.5"><div className="flex items-center gap-3"><Avatar name={t.name} size={38} /><div><div className="font-semibold text-ink">{t.name}</div><div className="text-xs text-muted">{t.contact_email ?? t.contact_name ?? '—'}</div></div></div></td>
                    <td className="px-5 py-3.5 font-mono text-[13px] text-ink-2">{t.code}</td>
                    <td className="px-5 py-3.5 capitalize text-ink-2">{t.plan ?? '—'}</td>
                    <td className="px-5 py-3.5 text-muted">{t.max_employees ?? '∞'} staff · {t.max_admins} admins</td>
                    <td className="px-5 py-3.5"><Chip tone={s.tone}>{s.label}</Chip></td>
                    <td className="px-5 py-3.5 text-muted">{t.expires_at ? `${fmt.day(t.expires_at)} ${t.expires_at.slice(0, 4)}` : 'Never'}</td>
                    <td className="px-5 py-3.5 text-muted">{fmt.ago(t.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.data?.data.length === 0 && <Empty icon={<Building2 className="size-5" />} title="No companies yet" body="Sign up your first customer." action={<Button variant="primary" onClick={() => setCreating(true)}>New company</Button>} />}
        </div>
      </Card>
      {creating && <NewTenant onClose={() => setCreating(false)} />}
    </div>
  );
}

type Created = { data: Tenant; admins: { id: number; employee_code: string; name: string; email: string | null; password: string | null }[] };

function NewTenant({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const nextYear = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);
  const [f, setF] = useState({ name: '', code: '', contact_name: '', contact_email: '', timezone: 'Asia/Phnom_Penh', country_code: 'KH', plan: 'business', max_employees: '100', expires_at: nextYear, max_admins: 3 });
  const [codeTouched, setCodeTouched] = useState(false);
  const [admins, setAdmins] = useState([0, 1, 2].map((i) => ({ name: i === 0 ? '' : '', employee_code: `ADMIN${i + 1}`, email: '', password: '' })));
  const [result, setResult] = useState<Created | null>(null);
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 30);
  const create = useAction(
    () => api<Created>('/central/tenants', {
      method: 'POST',
      body: { ...f, max_employees: f.max_employees ? Number(f.max_employees) : null, contact_email: f.contact_email || null, contact_name: f.contact_name || null,
        admins: admins.slice(0, f.max_admins).map((a, i) => ({ name: a.name || `${f.name} Admin ${i + 1}`, employee_code: a.employee_code || `ADMIN${i + 1}`, email: a.email || null, password: a.password || null })) },
    }),
    { invalidate: [['tenants']], onSuccess: setResult },
  );
  const copyAll = () => {
    if (!result) return;
    const text = [`${result.data.name} is ready on KHCOLO Atten`, `Company code: ${result.data.code}`, ...result.admins.map((a) => `${a.name} — ID ${a.employee_code}${a.password ? ` — password ${a.password}` : ''}`)].join('\n');
    navigator.clipboard?.writeText(text).then(() => toast('success', 'Copied sign-in details.'));
  };
  const e = (k: string) => fieldError(create.error, k);

  return (
    <Drawer open onClose={onClose} width={620} title={result ? 'Company created' : 'New company'} description={result ? `Database provisioned for ${result.data.name}` : 'Creates a new database, sets up working hours, leave types and 3 admin accounts.'}
      footer={result ? <><Button icon={<Copy className="size-4" />} onClick={copyAll}>Copy sign-in details</Button><Button variant="primary" onClick={() => navigate(`/platform/tenants/${result.data.id}`)}>Open company</Button></> : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)} icon={<Database className="size-4" />}>Create company</Button></>}>
      {result ? (
        <div className="space-y-5">
          <div className="flex items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <span className="grid size-11 place-items-center rounded-xl bg-emerald-500 text-white"><CheckCircle2 className="size-6" /></span>
            <div><div className="font-semibold text-emerald-900 dark:text-emerald-100">{result.data.name} is live</div><div className="text-sm text-emerald-800/80 dark:text-emerald-200/80">Company code <b className="font-mono">{result.data.code}</b> · {result.data.timezone}</div></div>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><ShieldCheck className="size-4" /> Admin accounts</div>
            <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
              {result.admins.map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={a.name} size={34} />
                  <div className="min-w-0 flex-1"><div className="truncate font-medium text-ink">{a.name}</div><div className="text-xs text-muted">ID <b className="font-mono text-ink-2">{a.employee_code}</b>{a.email ? ` · ${a.email}` : ''}</div></div>
                  {a.password ? <span className="rounded-lg bg-subtle px-2.5 py-1 font-mono text-sm font-semibold text-ink">{a.password}</span> : <span className="text-xs text-muted">password set</span>}
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Passwords are shown only once. Admins must change them at first sign-in.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name" error={e('name')} className="sm:col-span-2"><Input autoFocus value={f.name} onChange={(ev) => setF({ ...f, name: ev.target.value, code: codeTouched ? f.code : slug(ev.target.value) })} placeholder="Angkor Trading Co., Ltd." /></Field>
            <Field label="Company code" error={e('code')} hint="Staff type this to sign in. Lowercase letters, numbers, dashes."><Input value={f.code} onChange={(ev) => (setCodeTouched(true), setF({ ...f, code: slug(ev.target.value) }))} placeholder="angkor" className="font-mono" /></Field>
            <Field label="Timezone" error={e('timezone')}><Select value={f.timezone} onChange={(ev) => setF({ ...f, timezone: ev.target.value })}>{['Asia/Phnom_Penh', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Jakarta', 'Asia/Manila', 'UTC'].map((z) => <option key={z}>{z}</option>)}</Select></Field>
            <Field label="Contact person"><Input value={f.contact_name} onChange={(ev) => setF({ ...f, contact_name: ev.target.value })} /></Field>
            <Field label="Contact email" error={e('contact_email')}><Input type="email" value={f.contact_email} onChange={(ev) => setF({ ...f, contact_email: ev.target.value })} /></Field>
            <Field label="Country (public holidays)"><Select value={f.country_code} onChange={(ev) => setF({ ...f, country_code: ev.target.value })}>{[['KH', 'Cambodia'], ['TH', 'Thailand'], ['VN', 'Vietnam'], ['SG', 'Singapore'], ['MY', 'Malaysia'], ['ID', 'Indonesia'], ['PH', 'Philippines']].map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Select></Field>
          </section>
          <section>
            <div className="mb-2 text-sm font-semibold text-ink">Subscription</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {PLANS.map((p) => (
                <button key={p.value} type="button" onClick={() => setF({ ...f, plan: p.value, max_employees: p.employees ? String(p.employees) : '' })} className={cx('rounded-xl border p-3 text-left', f.plan === p.value ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line')}>
                  <div className="font-semibold text-ink">{p.label}</div><div className="text-xs text-muted">{p.employees ? `Up to ${p.employees} staff` : 'Unlimited staff'}</div>
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Max employees" error={e('max_employees')}><Input type="number" min={1} value={f.max_employees} onChange={(ev) => setF({ ...f, max_employees: ev.target.value })} placeholder="Unlimited" /></Field>
              <Field label="Admin seats" error={e('max_admins')}><Input type="number" min={1} max={10} value={f.max_admins} onChange={(ev) => setF({ ...f, max_admins: Math.max(1, Math.min(10, Number(ev.target.value))) })} /></Field>
              <Field label="Paid until" error={e('expires_at')}><Input type="date" value={f.expires_at} onChange={(ev) => setF({ ...f, expires_at: ev.target.value })} /></Field>
            </div>
          </section>
          <section>
            <div className="mb-2 flex items-center justify-between"><div className="text-sm font-semibold text-ink">Admin accounts</div><span className="text-xs text-muted">Leave passwords empty to generate them</span></div>
            <div className="space-y-2">
              {Array.from({ length: f.max_admins }, (_, i) => admins[i] ?? { name: '', employee_code: `ADMIN${i + 1}`, email: '', password: '' }).map((a, i) => (
                <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1.2fr_0.8fr_1.2fr]">
                  <Input value={a.name} onChange={(ev) => setAdmins((x) => Object.assign([...x], { [i]: { ...a, name: ev.target.value } }))} placeholder={`Admin ${i + 1} name`} />
                  <Input value={a.employee_code} onChange={(ev) => setAdmins((x) => Object.assign([...x], { [i]: { ...a, employee_code: ev.target.value } }))} placeholder={`ADMIN${i + 1}`} className="font-mono" />
                  <Input value={a.email} onChange={(ev) => setAdmins((x) => Object.assign([...x], { [i]: { ...a, email: ev.target.value } }))} placeholder="email (optional)" />
                </div>
              ))}
            </div>
          </section>
          {create.error && !fieldError(create.error, 'name') && !fieldError(create.error, 'code') ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{(create.error as Error).message}</div> : null}
        </div>
      )}
    </Drawer>
  );
}
