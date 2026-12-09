import { useQuery } from '@tanstack/react-query';
import { Camera, Check, MapPin, Pencil, Plus, QrCode, Send, Wifi } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, Chip, cx, Field, Input, Modal, PageHeader, Section, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { WEEKDAYS } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import type { CorrectionType, LeaveType } from '@/lib/types';
import { tr } from '@/lib/i18n';

type Settings = {
  weekend_days: number[]; half_days: number[]; afternoon_days: number[]; checkin_verification: string; checkin_methods: Method[]; checkin_require_all: boolean; max_gps_accuracy_meters: number; leave_reset_basis: string; leave_approval: string; require_selfie: boolean;
  allowed_modes: string[]; telegram_bot_token: string | null; telegram_chat_id: string | null; telegram_events: string[];
};

const SETTING_DEFAULTS: Settings = {
  weekend_days: [0, 6], half_days: [], afternoon_days: [], checkin_verification: 'gps_or_ip', checkin_methods: ['gps', 'ip'], checkin_require_all: false, max_gps_accuracy_meters: 50, leave_reset_basis: 'calendar_year', leave_approval: 'head', require_selfie: false,
  allowed_modes: ['office', 'remote', 'field'], telegram_bot_token: null, telegram_chat_id: null, telegram_events: ['punch', 'request'],
};

type Method = 'gps' | 'ip' | 'qr';

/** Ways to prove someone is at the office. HR ticks one or more. */
const METHODS: { value: Method; title: string; body: string; icon: ReactNode }[] = [
  { value: 'gps', title: tr('GPS'), body: tr('Inside a work site geofence.'), icon: <MapPin className="size-5" /> },
  { value: 'ip', title: tr('Office Wi-Fi / IP'), body: tr('On the office network. Works with location off.'), icon: <Wifi className="size-5" /> },
  { value: 'qr', title: tr('Scan QR poster'), body: tr('Scan the code printed at the site entrance.'), icon: <QrCode className="size-5" /> },
];

export function SettingsPage() {
  const { can } = useAuth();
  const q = useQuery({
    queryKey: ['settings'], enabled: can('settings.manage'),
    // A company made before a setting existed may not send it yet: fill the gaps so the page never breaks.
    queryFn: () => api<{ data: Partial<Settings>; company: { name: string; code: string; timezone: string } }>('/settings').then((r) => ({ ...r, data: { ...SETTING_DEFAULTS, ...r.data } as Settings })),
  });
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => { if (q.data) setS(q.data.data); }, [q.data]);
  const save = useAction((body: Partial<Settings>) => api('/settings', { method: 'PUT', body }), { success: tr('Settings saved.'), invalidate: [['settings'], ['grid'], ['dashboard']] });
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));

  return (
    <div className="pb-10">
      <PageHeader title={tr('Settings')} subtitle={q.data ? `${q.data.company.name} · company code ${q.data.company.code} · ${q.data.company.timezone}` : tr('Company rules for attendance and leave.')}
        actions={s && <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(s)}>{tr('Save changes')}</Button>} />
      <div className="space-y-4 px-4 sm:px-6">
        {s && (
          <>
            <Section title={tr('Work week')} description={tr('Each day has a morning and an afternoon. Tap a block to turn it on or off. A day with both off is a weekend day and is never counted as an absence.')}>
              <div className="grid grid-cols-4 gap-2 p-5 sm:grid-cols-7">
                {WEEKDAYS.map((d, i) => {
                  const off = s.weekend_days.includes(i);
                  const am = !off && !s.afternoon_days.includes(i);
                  const pm = !off && !s.half_days.includes(i);
                  // The two blocks decide which list the day is in: full day, morning, afternoon or weekend.
                  const setDay = (nextAm: boolean, nextPm: boolean) => setS((x) => {
                    if (!x) return x;
                    const drop = (list: number[]) => list.filter((y) => y !== i);
                    return {
                      ...x,
                      weekend_days: !nextAm && !nextPm ? [...drop(x.weekend_days), i] : drop(x.weekend_days),
                      half_days: nextAm && !nextPm ? [...drop(x.half_days), i] : drop(x.half_days),
                      afternoon_days: !nextAm && nextPm ? [...drop(x.afternoon_days), i] : drop(x.afternoon_days),
                    };
                  });
                  const block = (on: boolean, label: string, time: string, toggle: () => void) => (
                    <button type="button" role="switch" aria-checked={on} aria-label={`${d} ${label}`} onClick={toggle}
                      className={cx('flex h-14 flex-col items-center justify-center rounded-lg border text-[12px] font-semibold transition', on ? 'border-brand-500 bg-brand-500 text-white shadow-sm hover:bg-brand-600' : 'hatch border-dashed border-line-strong text-muted hover:border-brand-400 hover:text-ink')}>
                      {label}
                      <span className={cx('text-[10px] font-medium', on ? 'text-white/80' : 'text-muted')}>{on ? time : tr('Off')}</span>
                    </button>
                  );
                  return (
                    <div key={d} className={cx('rounded-xl border p-1.5', off ? 'border-line bg-subtle' : 'border-line')}>
                      <div className={cx('pb-1.5 pt-0.5 text-center text-sm font-semibold', off ? 'text-muted' : 'text-ink')}>{d.slice(0, 3)}</div>
                      <div className="grid gap-1.5">
                        {block(am, tr('Morning'), tr('before 12:00'), () => setDay(!am, pm))}
                        {block(pm, tr('Afternoon'), tr('from 12:00'), () => setDay(am, !pm))}
                      </div>
                      <div className="pt-1.5 text-center text-[11px] font-medium text-muted">{off ? tr('Weekend') : am && pm ? tr('Full day') : am ? tr('Morning only') : tr('Afternoon only')}</div>
                    </div>
                  );
                })}
              </div>
              <p className="-mt-2 px-5 pb-5 text-[13px] text-muted">{tr('Morning keeps the sessions that start before noon and Afternoon the ones that start at noon or later, e.g. Morning 08:00–12:00 and Afternoon 13:00–17:00 in the standard shift. A shift with its own weekday pattern (Working Hours) decides its own days instead.')}</p>
            </Section>

            <Section title={tr('Check-in verification')} description={tr('How the app proves someone is at work when they tap Clock In.')}>
              <div className="space-y-4 p-5">
                <div className="text-sm font-semibold text-ink">{tr('Accepted methods')} <span className="font-normal text-muted">· {tr('tick one or more')}</span></div>
                <div className="grid gap-3 md:grid-cols-3">
                  {METHODS.map((m) => {
                    const on = s.checkin_methods.includes(m.value);
                    const last = on && s.checkin_methods.length === 1;
                    return (
                      <button key={m.value} type="button" role="checkbox" aria-checked={on} disabled={last} title={last ? tr('At least one method is needed.') : undefined}
                        onClick={() => set('checkin_methods', on ? s.checkin_methods.filter((x) => x !== m.value) : METHODS.map((x) => x.value).filter((x) => x === m.value || s.checkin_methods.includes(x)))}
                        className={cx('relative flex gap-3 rounded-2xl border p-4 text-left transition', on ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line hover:border-line-strong', last && 'cursor-default')}>
                        <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', on ? 'bg-brand-500 text-white' : 'bg-subtle text-ink-2')}>{m.icon}</span>
                        <span className="pr-6"><span className="block font-semibold text-ink">{m.title}</span><span className="mt-0.5 block text-[13px] text-muted">{m.body}</span></span>
                        <span className={cx('absolute right-4 top-4 grid size-[18px] place-items-center rounded-[5px] border', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-line-strong bg-surface')}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                      </button>
                    );
                  })}
                </div>
                {s.checkin_methods.length > 1 && (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="inline-flex rounded-xl border border-line bg-subtle p-1" role="radiogroup" aria-label={tr('How many methods must pass')}>
                      {[[false, tr('Any one is enough')], [true, tr('All are required')]].map(([v, l]) => (
                        <button key={String(v)} type="button" role="radio" aria-checked={s.checkin_require_all === v} onClick={() => set('checkin_require_all', v as boolean)}
                          className={cx('rounded-lg px-3 py-1.5 text-sm font-medium transition', s.checkin_require_all === v ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>{l as string}</button>
                      ))}
                    </div>
                    <span className="text-[13px] text-muted">
                      {s.checkin_require_all
                        ? tr('Strictest: every ticked check must pass, at the same site.')
                        : tr('Staff can clock in with whichever ticked method works for them.')}
                    </span>
                  </div>
                )}
              </div>
              <div className="grid gap-5 border-t border-line p-5 md:grid-cols-2">
                <Field label={`Reject GPS worse than ±${s.max_gps_accuracy_meters} m`} hint={tr('Fake-location apps and stale fixes are always rejected.')}>
                  <input type="range" min={10} max={200} step={5} value={s.max_gps_accuracy_meters} onChange={(e) => set('max_gps_accuracy_meters', Number(e.target.value))} className="accent-brand-500" />
                </Field>
                <div className="space-y-4">
                  <Toggle checked={s.require_selfie} onChange={(v) => set('require_selfie', v)} label={<span className="inline-flex items-center gap-2"><Camera className="size-4" /> {tr('Selfie with every check-in')}</span>} description={tr('Can be changed per employee.')} />
                  <div>
                    <div className="mb-2 text-sm font-semibold text-ink">{tr('Allowed work modes')}</div>
                    <div className="flex flex-wrap gap-4">
                      {[['office', tr('Office')], ['remote', tr('Remote')], ['field', tr('Field')]].map(([v, l]) => <Checkbox key={v} label={l} checked={s.allowed_modes.includes(v)} onChange={(on) => set('allowed_modes', on ? [...s.allowed_modes, v] : s.allowed_modes.filter((x) => x !== v))} />)}
                    </div>
                  </div>
                </div>
              </div>
            </Section>

            <Section title={tr('Leave approval')} description={tr('Who approves leave requests, for the whole company. HR means the company admins.')}>
              <div className="grid gap-3 p-5 md:grid-cols-3">
                {[
                  ['head', tr('Head only'), tr('The head of the unit approves.')],
                  ['head_then_hr', tr('Head, then HR'), tr('The head approves first, then HR gives the final approval.')],
                  ['hr', tr('HR only'), tr('Requests go straight to HR for approval.')],
                ].map(([v, t, b]) => (
                  <button key={v} onClick={() => set('leave_approval', v)} className={cx('rounded-2xl border p-4 text-left', s.leave_approval === v ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line')}>
                    <div className="font-semibold text-ink">{t}</div><div className="mt-0.5 text-[13px] text-muted">{b}</div>
                  </button>
                ))}
              </div>
            </Section>

            <Section title={tr('Leave year')} description={tr('Balances renew automatically; earlier years stay on record.')}>
              <div className="grid gap-3 p-5 md:grid-cols-2">
                {[['calendar_year', tr('Every 1 January'), tr('Everyone renews on the same day.')], ['hire_anniversary', "On each person's work anniversary", tr('Based on their hire date.')]].map(([v, t, b]) => (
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
          <Section title={tr('Telegram alerts')} description={tr('Post check-ins and requests to a Telegram group, like the CheckinMe bot.')}>
            <div className="grid gap-4 p-5 md:grid-cols-2">
              <Field label={tr('Bot token')} hint={tr('From @BotFather.')}><Input value={s.telegram_bot_token ?? ''} onChange={(e) => set('telegram_bot_token', e.target.value || null)} placeholder={tr('123456:ABC-DEF…')} /></Field>
              <Field label={tr('Group chat ID')}><Input value={s.telegram_chat_id ?? ''} onChange={(e) => set('telegram_chat_id', e.target.value || null)} placeholder="-1001234567890" /></Field>
              <div className="flex gap-6 md:col-span-2">
                <Checkbox label={tr('Check-ins')} checked={s.telegram_events.includes('punch')} onChange={(on) => set('telegram_events', on ? [...s.telegram_events, 'punch'] : s.telegram_events.filter((x) => x !== 'punch'))} />
                <Checkbox label={tr('Leave & requests')} checked={s.telegram_events.includes('request')} onChange={(on) => set('telegram_events', on ? [...s.telegram_events, 'request'] : s.telegram_events.filter((x) => x !== 'request'))} />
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
    <Section title={tr('Leave types')} description={tr("Changes apply from the next balance period; edit a person's entitlement on the Leave page.")} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ is_paid: true, requires_attachment: false, active: true, color: '#8B5CF6' })}>{tr('Add type')}</Button>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-subtle text-[13px] text-ink-2"><tr>{[tr('Type'), tr('Code'), tr('Days / year'), tr('Paid'), tr('Needs document'), tr('Status'), ''].map((h) => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {q.data?.map((t) => (
              <tr key={t.id} className="border-t border-line">
                <td className="px-5 py-3 font-semibold text-ink"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: t.color ?? '#8b5cf6' }} />{tr(t.name)}</td>
                <td className="px-5 py-3 text-muted">{t.code}</td>
                <td className="px-5 py-3 font-semibold text-ink tabular-nums">{t.days_per_year}</td>
                <td className="px-5 py-3">{t.is_paid ? <Chip tone="green">{tr('Paid')}</Chip> : <Chip>{tr('Unpaid')}</Chip>}</td>
                <td className="px-5 py-3">{t.requires_attachment ? <Chip tone="amber">{tr('Required')}</Chip> : <span className="text-muted">{tr('Optional')}</span>}</td>
                <td className="px-5 py-3">{t.active ? <Chip tone="green">{tr('Active')}</Chip> : <Chip>{tr('Hidden')}</Chip>}</td>
                <td className="px-5 py-3 text-right"><button className="rounded-lg p-1.5 text-muted hover:bg-subtle" onClick={() => setEdit(t)} aria-label={tr('Edit')}><Pencil className="size-4" /></button></td>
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
  const [f, setF] = useState({ name: t.name ?? '', code: t.code ?? '', days_per_year: t.days_per_year ?? 0, is_paid: t.is_paid ?? true, requires_attachment: t.requires_attachment ?? false, min_service_months: t.min_service_months ?? 0, color: t.color ?? '#8B5CF6', active: t.active ?? true });
  const save = useAction(() => api(t.id ? `/leave/types/${t.id}` : '/leave/types', { method: t.id ? 'PATCH' : 'POST', body: f }), { success: tr('Leave type saved.'), invalidate: [['leave-types'], ['balances']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={t.id ? tr('Edit {name}', { name: tr(t.name ?? '') }) : tr('New leave type')} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Name')} error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Maternity leave')} /></Field>
        <Field label={tr('Code')} error={fieldError(save.error, 'code')}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder={tr('maternity')} /></Field>
        <Field label={tr('Days per year')} error={fieldError(save.error, 'days_per_year')}><Input type="number" min={0} step={0.5} value={f.days_per_year} onChange={(e) => setF({ ...f, days_per_year: Number(e.target.value) })} /></Field>
        <Field label={tr('Months of service required')} error={fieldError(save.error, 'min_service_months')}><Input type="number" min={0} step={1} value={f.min_service_months} onChange={(e) => setF({ ...f, min_service_months: Number(e.target.value) })} /></Field>
        <Field label={tr('Colour')}><Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="p-1" /></Field>
        <div className="space-y-4 sm:col-span-2">
          <Toggle checked={f.is_paid} onChange={(v) => setF({ ...f, is_paid: v })} label={tr('Paid leave')} />
          <Toggle checked={f.requires_attachment} onChange={(v) => setF({ ...f, requires_attachment: v })} label={tr('Requires a document')} description={tr('e.g. a medical certificate photo.')} />
          <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={tr('Available to request')} />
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
  const save = useAction(() => api(edit?.id ? `/corrections/types/${edit.id}` : '/corrections/types', { method: edit?.id ? 'PATCH' : 'POST', body: f }), { success: tr('Saved.'), invalidate: [['correction-types']], onSuccess: () => setEdit(null) });
  return (
    <Section title={tr('Missed-punch types')} description={tr('Reasons staff pick when asking to fix a missed check-in, e.g. Normal (on site) or Forgot.')} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({})}>{tr('Add type')}</Button>}>
      <div className="flex flex-wrap gap-2 p-5">
        {q.data?.map((t) => (
          <button key={t.id} onClick={() => setEdit(t)} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm hover:border-line-strong">
            <span className="font-semibold text-ink">{tr(t.name)}</span>
            <span className="text-muted">{t.code}</span>
            {t.requires_attachment && <Chip tone="amber">{tr('photo')}</Chip>}
            {!t.active && <Chip>{tr('hidden')}</Chip>}
          </button>
        ))}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? tr('Edit {name}', { name: tr(edit.name ?? '') }) : tr('New missed-punch type')} footer={<><Button onClick={() => setEdit(null)}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Name')} error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Client visit')} /></Field>
          <Field label={tr('Code')} error={fieldError(save.error, 'code')}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder={tr('visit')} /></Field>
          <div className="space-y-4 sm:col-span-2">
            <Toggle checked={f.requires_attachment} onChange={(v) => setF({ ...f, requires_attachment: v })} label={tr('Photo required')} />
            <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={tr('Available')} />
          </div>
        </div>
      </Modal>
    </Section>
  );
}

