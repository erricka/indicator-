import { useQueryClient } from '@tanstack/react-query';
import { Building2, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ChangePasswordForm } from '@/components/ChangePassword';
import { PhotoPicker } from '@/components/PhotoPicker';
import { Button, Card, Chip, Field, Input, KeyValue, PageHeader, Section } from '@/components/ui';
import { api } from '@/lib/api';
import { useTenantUser } from '@/lib/auth';
import { fieldError, useAction } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import type { Me } from '@/lib/types';

const PERMISSION_LABEL: Record<string, string> = {
  'attendance.self': tr('Check in / out'), 'reports.self': tr('Own report'), 'reports.department': tr('Department reports'), 'reports.all': tr('All reports'), 'checkin.control': tr('Check-in control'),
  'staff.create': tr('Add staff'), 'staff.manage': tr('Manage staff'), 'requests.approve': tr('Approve requests'), 'corrections.edit': tr('Edit attendance'), 'settings.manage': tr('Company settings'), 'leave.manage': tr('Leave management'),
};

export function AccountPage() {
  const me = useTenantUser();
  const u = me.user;
  const qc = useQueryClient();
  const [phone, setPhone] = useState(u.phone ?? '');
  const savePhone = useAction(() => api<Me>('/me', { method: 'PATCH', body: { phone: phone.trim() || null } }), {
    success: tr('Phone number saved.'),
    onSuccess: (r) => qc.setQueryData(['me'], r),
  });
  return (
    <div className="pb-10">
      <PageHeader title={tr('My Account')} subtitle={tr('Your photo, contact details, role and password.')} />
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[380px_1fr]">
        <Card className="p-6">
          <div className="flex flex-col items-center text-center">
            <PhotoPicker<Me> name={u.name} src={u.avatar_url} endpoint="/me/photo" onSaved={(r) => qc.setQueryData(['me'], r)} />
            <div className="mt-4 text-xl font-semibold text-ink">{u.name}</div>
            <div className="text-sm text-muted">{u.position ?? '—'}</div>
            <Chip tone="blue" className="mt-3">{tr(u.role.charAt(0).toUpperCase() + u.role.slice(1))}</Chip>
          </div>
          <div className="mt-6 space-y-3 text-sm">
            <div className="flex items-center gap-3 text-ink-2"><ShieldCheck className="size-4 text-muted" /> {u.employee_code}</div>
            <div className="flex items-center gap-3 text-ink-2"><Building2 className="size-4 text-muted" /> {u.department?.name ?? '—'} · {me.tenant.name}</div>
            <div className="flex items-center gap-3 text-ink-2"><Mail className="size-4 text-muted" /> {u.email ?? '—'}</div>
            <div className="flex items-center gap-3 text-ink-2"><Phone className="size-4 text-muted" /> {u.phone ?? '—'}</div>
          </div>
        </Card>
        <div className="space-y-4">
          <Section title={tr('Contact')} description={tr('Your name, email and position are kept by HR. Ask them if something is wrong.')}>
            <form className="flex max-w-md flex-wrap items-end gap-3 p-5" onSubmit={(e) => (e.preventDefault(), savePhone.mutate(undefined))}>
              <Field label={tr('Phone number')} error={fieldError(savePhone.error, 'phone')} className="min-w-56 flex-1">
                <Input icon={<Phone className="size-4" />} type="tel" value={phone} onChange={(e) => { setPhone(e.target.value); savePhone.reset(); }} placeholder="+855 12 345 678" />
              </Field>
              <Button type="submit" variant="primary" loading={savePhone.isPending} disabled={phone.trim() === (u.phone ?? '')}>{tr('Save')}</Button>
            </form>
          </Section>
          <Section title={tr('Password')}><div className="max-w-md p-5"><ChangePasswordForm /></div></Section>
          <Section title={tr('What you can do')}>
            <div className="flex flex-wrap gap-2 p-5">{u.permissions.map((p) => <Chip key={p} tone="green">{tr(PERMISSION_LABEL[p] ?? p)}</Chip>)}</div>
            <div className="border-t border-line p-5"><KeyValue items={[[tr('Company code'), me.tenant.code], [tr('Timezone'), me.tenant.timezone], [tr('Plan'), me.tenant.plan ?? '—']]} /></div>
          </Section>
        </div>
      </div>
    </div>
  );
}
