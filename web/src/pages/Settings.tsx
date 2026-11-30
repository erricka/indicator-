import { useQuery } from '@tanstack/react-query';
import { Camera, MapPin, Pencil, Plus, QrCode, Send, ShieldCheck, Wifi } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, Chip, cx, Field, Input, Modal, PageHeader, Section, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { WEEKDAYS } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import type { CorrectionType, LeaveType } from '@/lib/types';

type Settings = {
  weekend_days: number[]; checkin_verification: string; max_gps_accuracy_meters: number; leave_reset_basis: string; require_selfie: boolean;
  allowed_modes: string[]; telegram_bot_token: string | null; telegram_chat_id: string | null; telegram_events: string[];
};

const VERIFICATION: { value: string; title: string; body: string; icon: ReactNode }[] = [
  { value: 'gps_or_ip', title: 'GPS or office Wi-Fi', body: 'Inside a site geofence, or on an office IP. Recommended.', icon: <ShieldCheck className="size-5" /> },
  { value: 'gps', title: 'GPS only', body: 'Must be inside a site geofence.', icon: <MapPin className="size-5" /> },
  { value: 'ip', title: 'Office Wi-Fi / IP only', body: "Must be on the office network.", icon: <Wifi className="size-5" /> },
  { value: 'gps_and_ip', title: 'GPS and Wi-Fi', body: 'Both must match. Strictest.', icon: <ShieldCheck className="size-5" /> },
  { value: 'qr', title: 'Scan QR poster', body: 'Scan the code printed at the site entrance.', icon: <QrCode className="size-5" /> },
];

export function SettingsPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['settings'], enabled: can('settings.manage'), queryFn: () => api<{ data: Settings; company: { name: string; code: string; timezone: string } }>('/settings') });
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => { if (q.data) setS(q.data.data); }, [q.data]);
  const save = useAction((body: Partial<Settings>) => api('/settings', { method: 'PUT', body }), { success: 'Settings saved.', invalidate: [['settings'], ['grid'], ['dashboard']] });
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));

  return (
    <div className="pb-10">
      <PageHeader title="Settings" subtitle={q.data ? `${q.data.company.name} · company code ${q.data.company.code} · ${q.data.company.timezone}` : 'Company rules for attendance and leave.'}
        actions={s && <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(s)}>Save changes</Button>} />
      <div className="space-y-4 px-4 sm:px-6">
        {s && (
          <>
            <Section title="Work week" description="Weekend days are never counted as absences.">
              <div className="flex flex-wrap gap-2 p-5">
                {WEEKDAYS.map((d, i) => {
                  const off = s.weekend_days.includes(i);
                  return (
                    <button key={d} onClick={() => set('weekend_days', off ? s.weekend_days.filter((x) => x !== i) : [...s.weekend_days, i])} className={cx('h-16 w-24 rounded-xl border text-sm font-semibold transition', off ? 'hatch border-line-strong text-muted' : 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200')}>
                      {d.slice(0, 3)}
                      <div className="text-[11px] font-medium">{off ? 'Weekend' : 'Working'}</div>
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title="Check-in verification" description="How the app proves someone is at work when they tap Clock In.">
              <div className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
                {VERIFICATION.map((v) => (
                  <button key={v.value} onClick={() => set('checkin_verification', v.value)} className={cx('flex gap-3 rounded-2xl border p-4 text-left transition', s.checkin_verification === v.value ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line hover:border-line-strong')}>
                    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', s.checkin_verification === v.value ? 'bg-brand-500 text-white' : 'bg-subtle text-ink-2')}>{v.icon}</span>
                    <span><span className="block font-semibold text-ink">{v.title}</span><span className="mt-0.5 block text-[13px] text-muted">{v.body}</span></span>
                  </button>
                ))}
              </div>
              <div className="grid gap-5 border-t border-line p-5 md:grid-cols-2">
                <Field label={`Reject GPS worse than ±${s.max_gps_accuracy_meters} m`} hint="Fake-location apps and stale fixes are always rejected.">
                  <input type="range" min={10} max={200} step={5} value={s.max_gps_accuracy_meters} onChange={(e) => set('max_gps_accuracy_meters', Number(e.target.value))} className="accent-brand-500" />
                </Field>
                <div className="space-y-4">
                  <Toggle checked={s.require_selfie} onChange={(v) => set('require_selfie', v)} label={<span className="inline-flex items-center gap-2"><Camera className="size-4" /> Selfie with every check-in</span>} description="Can be changed per employee." />
                  <div>
                    <div className="mb-2 text-sm font-semibold text-ink">Allowed work modes</div>
                    <div className="flex flex-wrap gap-4">
                      {[['office', 'Office'], ['remote', 'Remote'], ['field', 'Field']].map(([v, l]) => <Checkbox key={v} label={l} checked={s.allowed_modes.includes(v)} onChange={(on) => set('allowed_modes', on ? [...s.allowed_modes, v] : s.allowed_modes.filter((x) => x !== v))} />)}
                    </div>
                  </div>
                </div>
              </div>
            </Section>

            <Section title="Leave year" description="Balances renew automatically; earlier years stay on record.">
              <div className="grid gap-3 p-5 md:grid-cols-2">
                {[['calendar_year', 'Every 1 January', 'Everyone renews on the same day.'], ['hire_anniversary', "On each person's work anniversary", 'Based on their hire date.']].map(([v, t, b]) => (
                  <button key={v} onClick={() => set('leave_reset_basis', v)} className={cx('rounded-2xl border p-4 text-left', s.leave_reset_basis === v ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line')}>
                    <div className="font-semibold text-ink">{t}</div><div className="mt-0.5 text-[13px] text-muted">{b}</div>
                  </button>
                ))}
              </div>
            </Section>
          </>
        )}

        {can('leave.manage') && <LeaveTypes />}
        {can('leave.manage') && <CorrectionTypes />}

        {s && (
          <Section title="Telegram alerts" description="Post check-ins and requests to a Telegram group, like the CheckinMe bot.">
            <div className="grid gap-4 p-5 md:grid-cols-2">
              <Field label="Bot token" hint="From @BotFather."><Input value={s.telegram_bot_token ?? ''} onChange={(e) => set('telegram_bot_token', e.target.value || null)} placeholder="123456:ABC-DEF…" /></Field>
              <Field label="Group chat ID"><Input value={s.telegram_chat_id ?? ''} onChange={(e) => set('telegram_chat_id', e.target.value || null)} placeholder="-1001234567890" /></Field>
              <div className="flex gap-6 md:col-span-2">
                <Checkbox label="Check-ins" checked={s.telegram_events.includes('punch')} onChange={(on) => set('telegram_events', on ? [...s.telegram_events, 'punch'] : s.telegram_events.filter((x) => x !== 'punch'))} />
                <Checkbox label="Leave & requests" checked={s.telegram_events.includes('request')} onChange={(on) => set('telegram_events', on ? [...s.telegram_events, 'request'] : s.telegram_events.filter((x) => x !== 'request'))} />
              </div>
              <div className="flex items-center gap-2 text-[13px] text-muted md:col-span-2"><Send className="size-4" /> Messages are sent in the background; a wrong token never blocks check-in.</div>
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}

function LeaveTypes() {
  const q = useQuery({ queryKey: ['leave-types'], queryFn: () => api<{ data: LeaveType[] }>('/leave/types').then((r) => r.data) });
  const [edit, setEdit] = useState<Partial<LeaveType> | null>(null);
  return (
    <Section title="Leave types" description="Changes apply from the next balance period; edit a person's entitlement on the Leave page." actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ is_paid: true, requires_attachment: false, active: true, color: '#8B5CF6' })}>Add type</Button>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-subtle text-[13px] text-ink-2"><tr>{['Type', 'Code', 'Days / year', 'Paid', 'Needs document', 'Status', ''].map((h) => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {q.data?.map((t) => (
              <tr key={t.id} className="border-t border-line">
                <td className="px-5 py-3 font-semibold text-ink"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: t.color ?? '#8b5cf6' }} />{t.name}</td>
                <td className="px-5 py-3 text-muted">{t.code}</td>
                <td className="px-5 py-3 font-semibold text-ink tabular-nums">{t.days_per_year}</td>
                <td className="px-5 py-3">{t.is_paid ? <Chip tone="green">Paid</Chip> : <Chip>Unpaid</Chip>}</td>
                <td className="px-5 py-3">{t.requires_attachment ? <Chip tone="amber">Required</Chip> : <span className="text-muted">Optional</span>}</td>
                <td className="px-5 py-3">{t.active ? <Chip tone="green">Active</Chip> : <Chip>Hidden</Chip>}</td>
                <td className="px-5 py-3 text-right"><button className="rounded-lg p-1.5 text-muted hover:bg-subtle" onClick={() => setEdit(t)} aria-label="Edit"><Pencil className="size-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <LeaveTypeModal t={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function LeaveTypeModal({ t, onClose }: { t: Partial<LeaveType>; onClose: () => void }) {
  const [f, setF] = useState({ name: t.name ?? '', code: t.code ?? '', days_per_year: t.days_per_year ?? 0, is_paid: t.is_paid ?? true, requires_attachment: t.requires_attachment ?? false, color: t.color ?? '#8B5CF6', active: t.active ?? true });
  const save = useAction(() => api(t.id ? `/leave/types/${t.id}` : '/leave/types', { method: t.id ? 'PATCH' : 'POST', body: f }), { success: 'Leave type saved.', invalidate: [['leave-types'], ['balances']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={t.id ? `Edit ${t.name}` : 'New leave type'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Maternity leave" /></Field>
        <Field label="Code" error={fieldError(save.error, 'code')}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="maternity" /></Field>
        <Field label="Days per year" error={fieldError(save.error, 'days_per_year')}><Input type="number" min={0} step={0.5} value={f.days_per_year} onChange={(e) => setF({ ...f, days_per_year: Number(e.target.value) })} /></Field>
        <Field label="Colour"><Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="p-1" /></Field>
        <div className="space-y-4 sm:col-span-2">
          <Toggle checked={f.is_paid} onChange={(v) => setF({ ...f, is_paid: v })} label="Paid leave" />
          <Toggle checked={f.requires_attachment} onChange={(v) => setF({ ...f, requires_attachment: v })} label="Requires a document" description="e.g. a medical certificate photo." />
          <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Available to request" />
        </div>
      </div>
    </Modal>
  );
}

function CorrectionTypes() {
  const q = useQuery({ queryKey: ['correction-types'], queryFn: () => api<{ data: CorrectionType[] }>('/corrections/types').then((r) => r.data) });
  const [edit, setEdit] = useState<Partial<CorrectionType> | null>(null);
  const [f, setF] = useState({ name: '', code: '', requires_attachment: false, active: true });
  useEffect(() => { if (edit) setF({ name: edit.name ?? '', code: edit.code ?? '', requires_attachment: edit.requires_attachment ?? false, active: edit.active ?? true }); }, [edit]);
  const save = useAction(() => api(edit?.id ? `/corrections/types/${edit.id}` : '/corrections/types', { method: edit?.id ? 'PATCH' : 'POST', body: f }), { success: 'Saved.', invalidate: [['correction-types']], onSuccess: () => setEdit(null) });
  return (
    <Section title="Missed-punch types" description="Reasons staff pick when asking to fix a missed check-in, e.g. Normal (on site) or Forgot." actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({})}>Add type</Button>}>
      <div className="flex flex-wrap gap-2 p-5">
        {q.data?.map((t) => (
          <button key={t.id} onClick={() => setEdit(t)} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm hover:border-line-strong">
            <span className="font-semibold text-ink">{t.name}</span>
            <span className="text-muted">{t.code}</span>
            {t.requires_attachment && <Chip tone="amber">photo</Chip>}
            {!t.active && <Chip>hidden</Chip>}
          </button>
        ))}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name}` : 'New missed-punch type'} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Client visit" /></Field>
          <Field label="Code" error={fieldError(save.error, 'code')}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="visit" /></Field>
          <div className="space-y-4 sm:col-span-2">
            <Toggle checked={f.requires_attachment} onChange={(v) => setF({ ...f, requires_attachment: v })} label="Photo required" />
            <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Available" />
          </div>
        </div>
      </Modal>
    </Section>
  );
}

