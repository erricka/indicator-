import { Clock3, Coffee, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Checkbox, Chip, Field, Input, Modal, PageHeader, Section, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { fieldError, useAction, useShifts, useTimetables } from '@/lib/hooks';
import type { Shift, Timetable } from '@/lib/types';
import { tr } from '@/lib/i18n';

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const DAY_START = 6 * 60;
const DAY_END = 21 * 60;
const pct = (m: number) => `${((m - DAY_START) / (DAY_END - DAY_START)) * 100}%`;

/** Work 8–12 · Rest 12–1 · Work 1–5, drawn on a day ruler. */
function ShiftBar({ timetables }: { timetables: Timetable[] }) {
  const sorted = [...timetables].sort((a, b) => a.start_time.localeCompare(b.start_time));
  return (
    <div>
      <div className="relative h-11 overflow-hidden rounded-xl border border-line bg-subtle">
        {sorted.map((t, i) => {
          const next = sorted[i + 1];
          return (
            <div key={t.id}>
              <div className="absolute inset-y-1.5 flex items-center justify-center rounded-lg bg-brand-500 text-[12px] font-semibold text-white shadow-sm" style={{ left: pct(toMin(t.start_time)), width: `calc(${pct(toMin(t.end_time))} - ${pct(toMin(t.start_time))})` }}>
                <span className="truncate px-2">{tr(t.name)} · {t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}</span>
              </div>
              {next && toMin(next.start_time) > toMin(t.end_time) && (
                <div className="hatch absolute inset-y-1.5 flex items-center justify-center rounded-lg text-[11px] font-medium text-muted" style={{ left: pct(toMin(t.end_time)), width: `calc(${pct(toMin(next.start_time))} - ${pct(toMin(t.end_time))})` }}>
                  <Coffee className="size-3.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between px-0.5 text-[11px] text-muted tabular-nums">{[6, 9, 12, 15, 18, 21].map((h) => <span key={h}>{String(h).padStart(2, '0')}:00</span>)}</div>
    </div>
  );
}

export function SchedulesPage() {
  const timetables = useTimetables();
  const shifts = useShifts();
  const [tt, setTt] = useState<Partial<Timetable> | null>(null);
  const [shift, setShift] = useState<Partial<Shift> | null>(null);
  return (
    <div className="pb-10">
      <PageHeader title={tr('Working Hours')} subtitle={tr('Sessions (timetables) are the blocks people check in and out of. A shift combines sessions into a working day.')} />
      <div className="space-y-4 px-4 sm:px-6">
        <Section title={tr('Shifts')} description={tr('Assign a shift to the company, a department or a person.')} actions={<Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => setShift({ timetables: [], is_default: false })}>{tr('New shift')}</Button>}>
          <div className="divide-y divide-line">
            {shifts.data?.map((s) => (
              <div key={s.id} className="grid gap-4 px-5 py-5 lg:grid-cols-[260px_1fr_auto] lg:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="size-3 rounded-full" style={{ background: s.color ?? '#2F6BFF' }} />
                    <span className="font-semibold text-ink">{tr(s.name)}</span>
                    {s.is_default && <Chip tone="blue" icon={<Star className="size-3" />}>{tr('Default')}</Chip>}
                  </div>
                  <div className="mt-1 text-[13px] text-muted">
                    {tr('{n} sessions · {h} h/day', { n: s.timetables.length, h: Math.round(s.timetables.reduce((a, t) => a + toMin(t.end_time) - toMin(t.start_time), 0) / 6) / 10 })}
                  </div>
                </div>
                <ShiftBar timetables={s.timetables} />
                <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setShift(s)}>{tr('Edit')}</Button>
              </div>
            ))}
          </div>
        </Section>
        <Section title={tr('Sessions (timetables)')} description={tr('Check-in window, grace period and check-out window for each block.')} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setTt({ checkin_opens_before: 60, late_grace_minutes: 10, checkout_closes_after: 240, require_checkout: true })}>{tr('New session')}</Button>}>
          <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
            {timetables.data?.map((t) => (
              <button key={t.id} onClick={() => setTt(t)} className="bg-surface p-5 text-left hover:bg-subtle/60">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold text-ink"><Clock3 className="size-4 text-brand-500" />{tr(t.name)}</span>
                  <Pencil className="size-3.5 text-muted" />
                </div>
                <div className="mt-2 text-2xl font-semibold text-ink tabular-nums">{t.start_time.slice(0, 5)} – {t.end_time.slice(0, 5)}</div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  <Chip>{tr('Opens {n}m early', { n: t.checkin_opens_before })}</Chip>
                  <Chip tone="amber">{tr('Late after {n}m', { n: t.late_grace_minutes })}</Chip>
                  <Chip>{t.require_checkout ? tr('Check-out until +{n}m', { n: t.checkout_closes_after }) : tr('No check-out')}</Chip>
                </div>
              </button>
            ))}
          </div>
        </Section>
      </div>
      {tt && <TimetableModal t={tt} onClose={() => setTt(null)} />}
      {shift && <ShiftModal s={shift} all={timetables.data ?? []} onClose={() => setShift(null)} />}
    </div>
  );
}

function TimetableModal({ t, onClose }: { t: Partial<Timetable>; onClose: () => void }) {
  const [f, setF] = useState({ name: t.name ?? '', start_time: t.start_time?.slice(0, 5) ?? '08:00', end_time: t.end_time?.slice(0, 5) ?? '12:00', checkin_opens_before: t.checkin_opens_before ?? 60, late_grace_minutes: t.late_grace_minutes ?? 10, checkout_closes_after: t.checkout_closes_after ?? 240, require_checkout: t.require_checkout ?? true });
  const save = useAction(() => api(t.id ? `/timetables/${t.id}` : '/timetables', { method: t.id ? 'PATCH' : 'POST', body: f }), { success: tr('Session saved.'), invalidate: [['timetables'], ['shifts']], onSuccess: onClose });
  const remove = useAction(() => api(`/timetables/${t.id}`, { method: 'DELETE' }), { success: tr('Session removed.'), invalidate: [['timetables'], ['shifts']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={t.id ? `Edit ${tr(t.name ?? "")}` : tr('New session')} footer={<>{t.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => confirm(tr('Remove this session?')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}<Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Name')} className="sm:col-span-2" error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Morning')} /></Field>
        <Field label={tr('Starts')} error={fieldError(save.error, 'start_time')}><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
        <Field label={tr('Ends')} error={fieldError(save.error, 'end_time')}><Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></Field>
        <Field label={tr('Check-in opens (min before)')}><Input type="number" min={0} value={f.checkin_opens_before} onChange={(e) => setF({ ...f, checkin_opens_before: Number(e.target.value) })} /></Field>
        <Field label={tr('Late after (grace, min)')}><Input type="number" min={0} value={f.late_grace_minutes} onChange={(e) => setF({ ...f, late_grace_minutes: Number(e.target.value) })} /></Field>
        <Field label={tr('Check-out allowed until (min after end)')} className="sm:col-span-2" hint={tr("Capped at the next session's start.")}><Input type="number" min={0} value={f.checkout_closes_after} onChange={(e) => setF({ ...f, checkout_closes_after: Number(e.target.value) })} /></Field>
        <div className="sm:col-span-2"><Toggle checked={f.require_checkout} onChange={(v) => setF({ ...f, require_checkout: v })} label={tr('Require check-out')} description={tr('If off, only a check-in is needed for this session.')} /></div>
      </div>
    </Modal>
  );
}

function ShiftModal({ s, all, onClose }: { s: Partial<Shift>; all: Timetable[]; onClose: () => void }) {
  const [f, setF] = useState({ name: s.name ?? '', color: s.color ?? '#2F6BFF', is_default: s.is_default ?? false, timetable_ids: (s.timetables ?? []).map((t) => t.id) });
  const save = useAction(() => api(s.id ? `/shifts/${s.id}` : '/shifts', { method: s.id ? 'PATCH' : 'POST', body: f }), { success: tr('Shift saved.'), invalidate: [['shifts']], onSuccess: onClose });
  const remove = useAction(() => api(`/shifts/${s.id}`, { method: 'DELETE' }), { success: tr('Shift removed.'), invalidate: [['shifts']], onSuccess: onClose });
  const chosen = all.filter((t) => f.timetable_ids.includes(t.id));
  return (
    <Modal open onClose={onClose} width={600} title={s.id ? `Edit ${s.name}` : tr('New shift')} footer={<>{s.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => confirm(tr('Remove this shift?')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}<Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save shift')}</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label={tr('Name')} error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Standard 08:00–17:00')} /></Field>
          <Field label={tr('Colour')}><Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="p-1" /></Field>
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-2">{tr('Sessions in this shift')}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {all.map((t) => <Card key={t.id} className="px-3 py-2.5"><Checkbox checked={f.timetable_ids.includes(t.id)} onChange={(v) => setF({ ...f, timetable_ids: v ? [...f.timetable_ids, t.id] : f.timetable_ids.filter((x) => x !== t.id) })} label={<span><b className="font-semibold text-ink">{tr(t.name)}</b> <span className="text-muted">{t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}</span></span>} /></Card>)}
          </div>
          {fieldError(save.error, 'timetable_ids') && <div className="mt-1 text-xs text-red-600">{fieldError(save.error, 'timetable_ids')}</div>}
        </div>
        {chosen.length > 0 && <ShiftBar timetables={chosen} />}
        <Toggle checked={f.is_default} onChange={(v) => setF({ ...f, is_default: v })} label={tr('Company default')} description={tr('Used for anyone without a department or personal shift.')} />
      </div>
    </Modal>
  );
}
