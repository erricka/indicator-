import { ChevronDown, History } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Avatar, Chip, Empty, cx, type Tone } from '@/components/ui';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';

/** One entry of the company or platform audit log (`GET /audit-log`, `GET /central/audit-log`). */
export type AuditEntry = {
  id: number;
  at: string;
  actor: { id: number; name: string | null } | null;
  action: string;
  subject: { type: string; id: string | null; label: string | null } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  tenant_id?: string | null;
};

/** Names for ids that appear in changes (units, shifts, sessions, sites, people). */
export type AuditLookups = { [field: string]: ((id: number) => string | undefined) | undefined };

const NOUN: Record<string, string> = {
  employee: 'employee', department: 'unit', timetable: 'working period', shift: 'shift', roster: 'roster entry',
  holiday: 'holiday', site: 'work site', setting: 'setting', leave_type: 'leave type', missed_punch_type: 'missed-punch type',
  company: 'company', leave_balance: 'leave balance', announcement: 'announcement', holidays: 'public holidays',
};
export const AUDIT_TONE: Record<string, Tone> = {
  employee: 'blue', department: 'purple', timetable: 'amber', shift: 'amber', roster: 'amber', holiday: 'green', holidays: 'green',
  site: 'green', setting: 'gray', leave_type: 'purple', missed_punch_type: 'purple', announcement: 'blue', company: 'blue', leave_balance: 'purple',
};

/** Readable names for the columns that show up in changes. */
const FIELD: Record<string, string> = {
  name: 'Name', code: 'Code', employee_code: 'Employee ID', email: 'Email', phone: 'Phone', role: 'Role', position: 'Position',
  department_id: 'Unit', shift_id: 'Shift', hire_date: 'Hire date', status: 'Status', language: 'Language', attendance_rules: 'Check-in rules',
  avatar_path: 'Photo', location_ids: 'Work sites', timetable_ids: 'Sessions', kind: 'Kind', parent_id: 'Part of', head_user_id: 'Head',
  default_shift_id: 'Default shift', start_time: 'Start', end_time: 'End', checkin_opens_before: 'Check-in opens before (min)',
  late_grace_minutes: 'Late after (min)', checkout_closes_after: 'Check-out closes after (min)', require_checkout: 'Check-out required',
  color: 'Colour', is_default: 'Default', date: 'Date', local_name: 'Khmer name', type: 'Type', source: 'Source', address: 'Address',
  latitude: 'Latitude', longitude: 'Longitude', radius_meters: 'Radius (m)', polygon: 'Area', ip_ranges: 'Office IP ranges', qr_secret: 'Entrance QR code',
  active: 'Active', value: 'Value', days_per_year: 'Days per year', is_paid: 'Paid', requires_attachment: 'Attachment required', min_service_months: 'Months of service required', position_order: 'Order',
  start_date: 'From', end_date: 'To', note: 'Note', user_id: 'Person', created_by: 'Created by', plan: 'Plan', max_employees: 'Max employees',
  max_admins: 'Admin seats', expires_at: 'Paid until', timezone: 'Timezone', country_code: 'Country', contact_name: 'Contact person',
  contact_email: 'Contact email', database: 'Database', admins: 'Admin accounts', year: 'Year', imported: 'Imported', title: 'Title', body: 'Message',
  department_ids: 'Units', user_ids: 'People', sent_to: 'Sent to', weekend_days: 'Weekend days', checkin_verification: 'Check-in verification',
  max_gps_accuracy_meters: 'GPS accuracy limit (m)', leave_reset_basis: 'Leave year', require_selfie: 'Selfie required', allowed_modes: 'Work modes',
  telegram_bot_token: 'Telegram bot token', telegram_chat_id: 'Telegram chat', telegram_events: 'Telegram alerts',
  entitled_days: 'Entitled days', days: 'Days', reason: 'Reason', effective_from: 'Effective from',
};
const fieldName = (key: string) => tr(FIELD[key] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));

export function auditValue(key: string, value: unknown, lookups: AuditLookups = {}): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? tr('Yes') : tr('No');
  const look = lookups[key] ?? lookups[key.replace(/_ids$/, '_id')];
  if (look && typeof value === 'number') return look(value) ?? `#${value}`;
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value.map((v) => (look && typeof v === 'number' ? look(v) ?? `#${v}` : typeof v === 'object' ? JSON.stringify(v) : String(v))).join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** "Ada Admin changed employee Sokha Kim (KH-0241)" */
export function describeAudit(e: AuditEntry): ReactNode {
  const actor = <b className="font-semibold text-ink">{e.actor?.name ?? tr('System')}</b>;
  const type = e.subject?.type ?? e.action.split('.')[0];
  const thing = <span><span className="text-muted">{tr(NOUN[type] ?? type)}</span> <b className="font-semibold text-ink">{e.subject?.label ?? ''}</b></span>;
  const verb = e.action.split('.').slice(1).join('.');
  const parts = (template: string, vars: Record<string, ReactNode>) => {
    const out: ReactNode[] = [];
    tr(template).split(/(\{\w+\})/).forEach((p, i) => {
      const m = /^\{(\w+)\}$/.exec(p);
      out.push(m ? <span key={i}>{vars[m[1]]}</span> : p);
    });
    return <>{out}</>;
  };
  switch (`${type}.${verb}`) {
    case 'holidays.imported': return parts('{actor} imported public holidays for {year}', { actor, year: <b className="font-semibold text-ink">{String(e.after?.year ?? '')}</b> });
    case 'announcement.sent': return parts('{actor} sent the announcement {title}', { actor, title: <b className="font-semibold text-ink">“{String(e.after?.title ?? '')}”</b> });
    case 'employee.password_changed': return parts('{actor} changed their own password', { actor });
    case 'employee.password_reset_by_code': return parts('{actor} reset their own password with an emailed code', { actor });
    case 'company.admin_added': return parts('{actor} added {name} as an admin of {thing}', { actor, thing, name: <b className="font-semibold text-ink">{String(e.after?.name ?? '')}</b> });
    case 'company.admin_promoted': return parts('{actor} made {name} an admin of {thing}', { actor, thing, name: <b className="font-semibold text-ink">{String(e.after?.name ?? '')}</b> });
    case 'company.admin_demoted': return parts('{actor} changed {name} from admin to {role} in {thing}', { actor, thing, name: <b className="font-semibold text-ink">{String(e.after?.name ?? '')}</b>, role: tr(e.after?.role === 'staff' ? 'staff' : 'supervisor') });
    case 'company.admin_removed': return parts('{actor} removed admin {name} from {thing}', { actor, thing, name: <b className="font-semibold text-ink">{String(e.after?.name ?? '')}</b> });
    case 'company.create_failed': return parts('{actor} tried to create {name}, but the setup failed', { actor, name: <b className="font-semibold text-ink">{String(e.after?.name ?? e.after?.code ?? '')}</b> });
  }
  const template: Record<string, string> = {
    created: '{actor} added {thing}', updated: '{actor} changed {thing}', deleted: '{actor} removed {thing}',
    password_reset: '{actor} reset the password of {thing}', sites_changed: '{actor} changed the work sites of {thing}',
    sessions_changed: '{actor} changed the sessions of {thing}', admin_password_reset: '{actor} reset an admin password of {thing}',
    adjusted: '{actor} adjusted {thing}', job_changed: '{actor} changed the job of {thing}',
    photo_changed: '{actor} changed the photo of {thing}', photo_removed: '{actor} removed the photo of {thing}',
  };
  return parts(template[verb] ?? '{actor} · {action} {thing}', { actor, thing, action: e.action });
}

export function ChangeTable({ entry, lookups }: { entry: AuditEntry; lookups?: AuditLookups }) {
  const keys = [...new Set([...Object.keys(entry.before ?? {}), ...Object.keys(entry.after ?? {})])].sort();
  if (keys.length === 0) return <div className="text-[13px] text-muted">{tr('No details recorded.')}</div>;
  const both = !!entry.before && !!entry.after;
  // A setting is stored as {value}; show it under the setting's own name.
  const label = (k: string) => (k === 'value' && entry.subject?.type === 'setting' && entry.subject.label ? fieldName(entry.subject.label) : fieldName(k));
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[420px] text-left text-[13px]">
        <thead className="bg-subtle text-xs text-muted">
          <tr><th className="px-3 py-2 font-medium">{tr('Field')}</th>{both || entry.before ? <th className="px-3 py-2 font-medium">{tr('Before')}</th> : null}{both || entry.after ? <th className="px-3 py-2 font-medium">{tr('After')}</th> : null}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {keys.map((k) => (
            <tr key={k} className="align-top">
              <td className="px-3 py-2 font-medium text-ink-2">{label(k)}</td>
              {(both || entry.before) && <td className={cx('px-3 py-2 break-words text-muted', !entry.after && 'line-through')}>{auditValue(k, entry.before?.[k], lookups)}</td>}
              {(both || entry.after) && <td className="px-3 py-2 break-words font-medium text-ink">{auditValue(k, entry.after?.[k], lookups)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const dayKey = (at: string, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const clock = (at: string, timeZone?: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(at));

/** Entries grouped by day, newest first, each expandable to its changes. */
export function AuditList({ entries, lookups, timeZone, extra }: { entries: AuditEntry[]; lookups?: AuditLookups; timeZone?: string; extra?: (e: AuditEntry) => ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  if (entries.length === 0) return <Empty icon={<History className="size-6" />} title={tr('Nothing recorded yet')} body={tr('Changes appear here as people make them.')} />;
  const today = dayKey(new Date().toISOString(), timeZone);
  const groups: [string, AuditEntry[]][] = [];
  entries.forEach((e) => {
    const k = dayKey(e.at, timeZone);
    const last = groups[groups.length - 1];
    if (last && last[0] === k) last[1].push(e);
    else groups.push([k, [e]]);
  });
  return (
    <div className="space-y-5">
      {groups.map(([day, list]) => (
        <div key={day}>
          <div className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{day === today ? tr('Today') : fmt.dayLong(day)}</div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {list.map((e) => {
              const type = e.subject?.type ?? e.action.split('.')[0];
              const isOpen = open === e.id;
              return (
                <div key={e.id}>
                  <button type="button" onClick={() => setOpen(isOpen ? null : e.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-subtle" aria-expanded={isOpen}>
                    <Avatar name={e.actor?.name ?? '?'} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm leading-snug text-ink-2">{describeAudit(e)}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        <Chip tone={AUDIT_TONE[type] ?? 'gray'}>{tr(NOUN[type] ?? type)}</Chip>
                        <span>{clock(e.at, timeZone)}</span>
                        {e.ip && <span>· {e.ip}</span>}
                        {extra?.(e)}
                      </div>
                    </div>
                    <ChevronDown className={cx('mt-1 size-4 shrink-0 text-muted transition-transform', isOpen && 'rotate-180')} />
                  </button>
                  {isOpen && <div className="px-4 pb-4 sm:pl-[60px]"><ChangeTable entry={e} lookups={lookups} /></div>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
