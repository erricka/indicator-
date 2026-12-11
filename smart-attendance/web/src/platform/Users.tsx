import { useQuery } from '@tanstack/react-query';
import { Copy, Crown, KeyRound, Plus, ShieldCheck, UserCog } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Button, Card, Checkbox, Chip, Drawer, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Toggle, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { PlatformPermission, PlatformUser, Tenant } from '@/lib/types';

/** What each permission lets a sub-admin do, in the order shown. */
const PERMISSIONS: { value: PlatformPermission; label: string; hint: string }[] = [
  { value: 'tenants.view', label: tr('See companies'), hint: tr('The companies they look after.') },
  { value: 'tenants.create', label: tr('Create companies'), hint: tr('Each company they create is theirs to look after.') },
  { value: 'tenants.update', label: tr('Change companies'), hint: tr('Edit, suspend and re-activate them.') },
  { value: 'tenants.admin_passwords', label: tr('Reset HR admin passwords'), hint: tr("For their companies' HR admins.") },
  { value: 'tenants.reset_data', label: tr('Reset company data'), hint: tr('Clear attendance or start a company afresh.') },
  { value: 'audit.view', label: tr('See the activity log'), hint: tr('What happened to their companies.') },
  { value: 'monitoring.view', label: tr('See monitoring'), hint: tr('Usage and health of their companies.') },
];

type Form = { name: string; email: string; password: string; role: 'owner' | 'sub_admin'; status: 'active' | 'inactive'; permissions: PlatformPermission[]; all_tenants: boolean; tenant_ids: string[] };

const blank: Form = { name: '', email: '', password: '', role: 'sub_admin', status: 'active', permissions: ['tenants.view', 'tenants.create'], all_tenants: false, tenant_ids: [] };

/**
 * Owner portal users (owners only): who can sign in to the portal, as owner or
 * sub-admin, what each sub-admin may do and for which companies.
 */
export function PlatformUsersPage() {
  const { me } = useAuth();
  const list = useQuery({ queryKey: ['platform-users'], queryFn: () => api<{ data: PlatformUser[] }>('/central/users').then((r) => r.data) });
  const [editing, setEditing] = useState<PlatformUser | 'new' | null>(null);
  const [shown, setShown] = useState<{ email: string; password: string } | null>(null);
  const selfId = me?.type === 'super_admin' ? me.user.id : null;

  return (
    <div className="mx-auto max-w-[1200px] pb-10">
      <PageHeader title={tr('Users')} subtitle={tr('Who can sign in to the owner portal. Sub-admins only do what you allow, for the companies you give them.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>{tr('Add user')}</Button>} />
      <div className="px-4 sm:px-6">
        <Card className="overflow-x-auto">
          {list.isLoading ? <div className="p-5"><Skeleton className="h-32" /></div> : list.data?.length === 0 ? (
            <Empty icon={<UserCog className="size-5" />} title={tr('No users yet')} />
          ) : (
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs font-semibold tracking-wide text-muted uppercase">
                <tr><th className="px-5 py-3">{tr('User')}</th><th className="px-3 py-3">{tr('Role')}</th><th className="px-3 py-3">{tr('Can')}</th><th className="px-3 py-3">{tr('Companies')}</th><th className="px-3 py-3">{tr('Status')}</th><th className="px-3 py-3">{tr('Last sign-in')}</th></tr>
              </thead>
              <tbody>
                {list.data?.map((u) => (
                  <tr key={u.id} onClick={() => setEditing(u)} className="cursor-pointer border-t border-line align-top hover:bg-subtle/50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3"><Avatar name={u.name} size={34} />
                        <div><div className="font-semibold text-ink">{u.name}{u.id === selfId && <span className="ml-1.5 text-xs font-normal text-muted">({tr('you')})</span>}</div><div className="text-[13px] text-muted">{u.email}</div></div>
                      </div>
                    </td>
                    <td className="px-3 py-3">{u.role === 'owner' ? <Chip tone="blue" icon={<Crown className="size-3.5" />}>{tr('Owner')}</Chip> : <Chip icon={<ShieldCheck className="size-3.5" />}>{tr('Sub-admin')}</Chip>}</td>
                    <td className="px-3 py-3 text-[13px] text-ink-2">{u.role === 'owner' ? tr('Everything') : PERMISSIONS.filter((p) => u.permissions.includes(p.value)).map((p) => p.label).join(', ') || '—'}</td>
                    <td className="px-3 py-3 text-[13px] text-ink-2">{u.all_tenants ? tr('All companies') : u.tenants.map((t) => t.code).join(', ') || tr('Only those they create')}</td>
                    <td className="px-3 py-3">{u.status === 'active' ? <Chip tone="green">{tr('Active')}</Chip> : <Chip tone="gray">{tr('Switched off')}</Chip>}</td>
                    <td className="px-3 py-3 text-[13px] text-muted">{u.last_login_at ? fmt.ago(u.last_login_at) : tr('Never')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {editing && <UserDrawer user={editing === 'new' ? null : editing} self={editing !== 'new' && editing.id === selfId} onClose={() => setEditing(null)} onPassword={(email, password) => setShown({ email, password })} />}
      <Modal open={!!shown} onClose={() => setShown(null)} title={tr('Password')} description={shown?.email}
        footer={<><Button icon={<Copy className="size-4" />} onClick={() => shown && navigator.clipboard?.writeText(shown.password)}>{tr('Copy')}</Button><Button variant="primary" onClick={() => setShown(null)}>{tr('Done')}</Button></>}>
        <p className="text-sm text-muted">{tr('Give this password to the person. It is shown only once; they can change it after signing in.')}</p>
        <div className="mt-3 rounded-xl border border-line bg-subtle px-4 py-3 font-mono text-lg tracking-wide text-ink">{shown?.password}</div>
      </Modal>
    </div>
  );
}

function UserDrawer({ user, self, onClose, onPassword }: { user: PlatformUser | null; self: boolean; onClose: () => void; onPassword: (email: string, password: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState<Form>(() => user ? { name: user.name, email: user.email, password: '', role: user.role, status: user.status, permissions: user.permissions.filter((p) => p !== 'users.manage'), all_tenants: user.all_tenants, tenant_ids: user.tenants.map((t) => t.id) } : blank);
  const companies = useQuery({ queryKey: ['tenants', 'all'], queryFn: () => api<{ data: Tenant[] }>('/central/tenants', { query: { per_page: 500 } }).then((r) => r.data) });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const isOwner = f.role === 'owner';

  const save = useAction(() => {
    const body = { name: f.name, email: f.email, password: f.password || null, role: f.role, status: f.status, ...(isOwner ? {} : { permissions: f.permissions, all_tenants: f.all_tenants, tenant_ids: f.all_tenants ? [] : f.tenant_ids }) };
    return user ? api(`/central/users/${user.id}`, { method: 'PATCH', body }) : api<{ password: string | null }>('/central/users', { method: 'POST', body });
  }, {
    invalidate: [['platform-users']],
    onSuccess: (r) => {
      const generated = (r as { password?: string | null } | undefined)?.password;
      toast('success', user ? tr('User updated.') : tr('User added.'));
      if (generated) onPassword(f.email, generated);
      onClose();
    },
  });
  const reset = useAction(() => api<{ password: string }>(`/central/users/${user?.id}/reset-password`, { method: 'POST' }), {
    onSuccess: (r) => (onPassword(f.email, r.password), onClose()),
  });
  const err = (k: string) => fieldError(save.error, k);

  return (
    <Drawer open onClose={onClose} title={user ? user.name : tr('Add user')} description={user ? user.email : tr('They sign in to the owner portal with this email.')} width={520}
      footer={<>
        {user && <Button className="mr-auto" icon={<KeyRound className="size-4" />} loading={reset.isPending} onClick={() => confirm(tr('Give {name} a new password? They will be signed out everywhere.', { name: user.name })) && reset.mutate(undefined)}>{tr('New password')}</Button>}
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{user ? tr('Save changes') : tr('Add user')}</Button>
      </>}>
      <div className="space-y-4">
        <Field label={tr('Name')} error={err('name')}><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label={tr('Email')} error={err('email')}><Input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        {!user && <Field label={tr('Password')} hint={tr('Leave empty to make one up; it is shown once.')} error={err('password')}><Input type="text" value={f.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></Field>}
        <Field label={tr('Role')} hint={self ? tr('You cannot change your own role or switch yourself off.') : isOwner ? tr('Owners can do everything, including managing these users.') : tr('Sub-admins cannot manage users or change any owner.')}>
          <Select value={f.role} onChange={(e) => set('role', e.target.value as Form['role'])} disabled={self}>
            <option value="sub_admin">{tr('Sub-admin')}</option>
            <option value="owner">{tr('Owner')}</option>
          </Select>
        </Field>
        <Toggle checked={f.status === 'active'} onChange={(on) => set('status', on ? 'active' : 'inactive')} label={tr('Can sign in')} description={tr('Switching a user off signs them out at once.')} />
        {self && f.status !== 'active' && <div className="text-xs text-red-600">{tr('You cannot change your own role or switch yourself off.')}</div>}

        {!isOwner && (<>
          <div className="pt-2 text-sm font-semibold text-ink">{tr('What they can do')}</div>
          <div className="space-y-2.5">
            {PERMISSIONS.map((p) => (
              <div key={p.value}>
                <Checkbox checked={f.permissions.includes(p.value)} onChange={(on) => set('permissions', on ? [...f.permissions, p.value] : f.permissions.filter((x) => x !== p.value))} label={<span><span className="font-medium text-ink">{p.label}</span> <span className="text-muted">· {p.hint}</span></span>} />
              </div>
            ))}
          </div>
          <div className="pt-2 text-sm font-semibold text-ink">{tr('Companies they look after')}</div>
          <Toggle checked={f.all_tenants} onChange={(on) => set('all_tenants', on)} label={tr('All companies')} description={tr('Otherwise only the ones chosen here and those they create.')} />
          {!f.all_tenants && (
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-line p-3">
              {(companies.data ?? []).length === 0 && <div className="text-sm text-muted">{tr('No companies yet.')}</div>}
              {(companies.data ?? []).map((t) => (
                <Checkbox key={t.id} checked={f.tenant_ids.includes(t.id)} onChange={(on) => set('tenant_ids', on ? [...f.tenant_ids, t.id] : f.tenant_ids.filter((x) => x !== t.id))} label={<span><span className="font-medium text-ink">{t.name}</span> <span className="font-mono text-xs text-muted">{t.code}</span></span>} />
              ))}
            </div>
          )}
        </>)}
      </div>
    </Drawer>
  );
}
