import { Building2, Mail, Phone, ShieldCheck } from 'lucide-react';
import { ChangePasswordForm } from '@/components/ChangePassword';
import { Avatar, Card, Chip, KeyValue, PageHeader, Section } from '@/components/ui';
import { useTenantUser } from '@/lib/auth';

const PERMISSION_LABEL: Record<string, string> = {
  'attendance.self': 'Check in / out', 'reports.self': 'Own report', 'reports.department': 'Department reports', 'reports.all': 'All reports', 'checkin.control': 'Check-in control',
  'staff.create': 'Add staff', 'staff.manage': 'Manage staff', 'requests.approve': 'Approve requests', 'corrections.edit': 'Edit attendance', 'settings.manage': 'Company settings', 'leave.manage': 'Leave management',
};

export function AccountPage() {
  const me = useTenantUser();
  const u = me.user;
  return (
    <div className="pb-10">
      <PageHeader title="My Account" subtitle="Your profile, role and password." />
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[380px_1fr]">
        <Card className="p-6">
          <div className="flex flex-col items-center text-center">
            <Avatar name={u.name} size={88} src={u.avatar_url} />
            <div className="mt-4 text-xl font-semibold text-ink">{u.name}</div>
            <div className="text-sm text-muted">{u.position ?? '—'}</div>
            <Chip tone="blue" className="mt-3 capitalize">{u.role}</Chip>
          </div>
          <div className="mt-6 space-y-3 text-sm">
            <div className="flex items-center gap-3 text-ink-2"><ShieldCheck className="size-4 text-muted" /> {u.employee_code}</div>
            <div className="flex items-center gap-3 text-ink-2"><Building2 className="size-4 text-muted" /> {u.department?.name ?? '—'} · {me.tenant.name}</div>
            <div className="flex items-center gap-3 text-ink-2"><Mail className="size-4 text-muted" /> {u.email ?? '—'}</div>
            <div className="flex items-center gap-3 text-ink-2"><Phone className="size-4 text-muted" /> {u.phone ?? '—'}</div>
          </div>
        </Card>
        <div className="space-y-4">
          <Section title="Password"><div className="max-w-md p-5"><ChangePasswordForm /></div></Section>
          <Section title="What you can do">
            <div className="flex flex-wrap gap-2 p-5">{u.permissions.map((p) => <Chip key={p} tone="green">{PERMISSION_LABEL[p] ?? p}</Chip>)}</div>
            <div className="border-t border-line p-5"><KeyValue items={[['Company code', me.tenant.code], ['Timezone', me.tenant.timezone], ['Plan', me.tenant.plan ?? '—']]} /></div>
          </Section>
        </div>
      </div>
    </div>
  );
}
