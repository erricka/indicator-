import { CalendarClock, Clock3, Coffee, Moon, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, Checkbox, Chip, cx, Field, Input, Modal, PageHeader, Section, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt, iso } from '@/lib/format';
import { fieldError, useAction, useShifts, useTimetables } from '@/lib/hooks';
import type { Shift, Timetable, WeekPattern } from '@/lib/types';
import { formatDate, tr } from '@/lib/i18n';

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const overnight = (t: Pick<Timetable, 'start_time' | 'end_time'>) => t.end_time.slice(0, 5) <= t.start_time.slice(0, 5);
/** Paid minutes of a session: overnight sessions run past midnight; the unpaid break is not counted. */
const paid = (t: Timetable) => toMin(t.end_time) - toMin(t.start_time) + (overnight(t) ? 1440 : 0) - (t.break_minutes ?? 0);
/** Monday first, as people read a week. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const dayName = (d: number) => formatDate(new Date(2026, 10, 29 + d), { weekday: 'short' }); // 29 Nov 2026 is a Sunday

/** Work 8–12 · Rest 12–1 · Work 1–5, drawn on a day ruler (stretched to midnight for night sessions). */
function ShiftBar({ timetables }: { timetables: Timetable[] }) {
  const sorted = [...timetables].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const lo = Math.min(6 * 60, ...sorted.map((t) => toMin(t.start_time)));
  const hi = Math.max(21 * 60, ...sorted.map((t) => (overnight(t) ? 1440 : toMin(t.end_time))));
  const from = Math.floor(lo / 180) * 180;
  const to = Math.ceil(hi / 180) * 180;
  const pct = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  const ticks = Array.from({ length: (to - from) / 180 + 1 }, (_, i) => from / 60 + i * 3);
  return (
    <div>
      <div className="relative h-11 overflow-hidden rounded-xl border border-line bg-subtle">
        {sorted.map((t, i) => {
          const next = sorted[i + 1];
          const end = overnight(t) ? 1440 : toMin(t.end_time);
          return (
            <div key={t.id}>
              <div className={cx('absolute inset-y-1.5 flex items-center justify-center rounded-lg text-[12px] font-semibold text-white shadow-sm', overnight(t) ? 'rounded-r-none bg-indigo-600' : 'bg-brand-500')} style={{ left: pct(toMin(t.start_time)), width: `calc(${pct(end)} - ${pct(toMin(t.start_time))})` }}>
                <span className="truncate px-2">{tr(t.name)} · {t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}{overnight(t) ? ` ${tr('(+1 day)')}` : ''}</span>
              </div>
              {next && toMin(next.start_time) > end && (
                <div className="hatch absolute inset-y-1.5 flex items-center justify-center rounded-lg text-[11px] font-medium text-muted" style={{ left: pct(end), width: `calc(${pct(toMin(next.start_time))} - ${pct(end)})` }}>
                  <Coffee className="size-3.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between px-0.5 text-[11px] text-muted tabular-nums">{ticks.map((h) => <span key={h}>{String(h % 24).padStart(2, '0')}:00</span>)}</div>
    </div>
  );
}

/** "Mon–Fri: Morning, Afternoon · Sat: Morning" */
function patternText(pattern: WeekPattern, all: Timetable[]) {
  const groups: { days: number[]; ids: string }[] = [];
  for (const d of WEEK) {
    const ids = (pattern[String(d)] ?? []).slice().sort().join(',');
    if (!ids) continue;
    const last = groups.at(-1);
    if (last && last.ids === ids && WEEK.indexOf(last.days.at(-1)!) === WEEK.indexOf(d) - 1) last.days.push(d);
    else groups.push({ days: [d], ids });
  }
  return groups.map((g) => {
    const days = g.days.length > 2 ? `${dayName(g.days[0])}–${dayName(g.days.at(-1)!)}` : g.days.map(dayName).join(', ');
    return `${days}: ${g.ids.split(',').map((id) => tr(all.find((t) => t.id === Number(id))?.name ?? '?')).join(', ')}`;
  }).join(' · ');
}

/** The company work week from Settings: weekend, morning-only and afternoon-only days (0 = Sunday). */
type CompanyWeek = { weekend_days: number[]; half_days: number[]; afternoon_days: number[] };
const dayKind = (w: CompanyWeek, d: number) => (w.weekend_days.includes(d) ? 'weekend' : w.half_days.includes(d) ? 'morning' : w.afternoon_days.includes(d) ? 'afternoon' : 'full');
/** The sessions starting before noon (morning) or from noon (afternoon); all of them if none match, as the server does. */
const partOf = (ids: number[], all: Timetable[], morning: boolean) => {
  const kept = ids.filter((id) => ((all.find((t) => t.id === id)?.start_time ?? '99') < '12:00') === morning);
  return kept.length ? kept : ids;
};

/** "Mon–Fri: full day · Sat: morning only · Sun: weekend" */
function weekText(w: CompanyWeek) {
  const label = { full: tr('full day'), morning: tr('morning only'), afternoon: tr('afternoon only'), weekend: tr('weekend') };
  const groups: { days: number[]; kind: keyof typeof label }[] = [];
  for (const d of WEEK) {
    const kind = dayKind(w, d);
    const last = groups.at(-1);
    if (last && last.kind === kind) last.days.push(d);
    else groups.push({ days: [d], kind });
  }
  return groups.map((g) => `${g.days.length > 2 ? `${dayName(g.days[0])}–${dayName(g.days.at(-1)!)}` : g.days.map(dayName).join(', ')}: ${label[g.kind]}`).join(' · ');
}

export function SchedulesPage() {
  const timetables = useTimetables();
  const shifts = useShifts();
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<{ data: Partial<CompanyWeek> }>('/settings').then((r) => r.data) });
  const week: CompanyWeek = { weekend_days: settings.data?.weekend_days ?? [0, 6], half_days: settings.data?.half_days ?? [], afternoon_days: settings.data?.afternoon_days ?? [] };
  const [tt, setTt] = useState<Partial<Timetable> | null>(null);
  const [shift, setShift] = useState<Partial<Shift> | null>(null);
  const all = timetables.data ?? [];
  return (
    <div className="pb-10">
      <PageHeader title={tr('Working Hours')} subtitle={tr('Sessions (timetables) are the blocks people check in and out of. A shift combines sessions into a working day.')} />
      <div className="space-y-4 px-4 sm:px-6">
        <Section title={tr('Shifts')} description={tr('Assign a shift to the company, a department or a person. Changes take effect on a date; earlier days keep the hours they had.')} actions={<Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => setShift({ timetables: [], is_default: false, weekdays: null })}>{tr('New shift')}</Button>}>
          <div className="divide-y divide-line">
            {shifts.data?.map((s) => {
              const upcoming = s.versions?.filter((v) => v.upcoming) ?? [];
              return (
                <div key={s.id} className="grid gap-4 px-5 py-5 lg:grid-cols-[260px_1fr_auto] lg:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full" style={{ background: s.color ?? '#2F6BFF' }} />
                      <span className="font-semibold text-ink">{tr(s.name)}</span>
                      {s.is_default && <Chip tone="blue" icon={<Star className="size-3" />}>{tr('Default')}</Chip>}
                    </div>
                    <div className="mt-1 text-[13px] text-muted">
                      {tr('{n} sessions · {h} h/day', { n: s.timetables.length, h: Math.round(s.timetables.reduce((a, t) => a + paid(t), 0) / 6) / 10 })}
                    </div>
                    {s.weekdays
                      ? <div className="mt-1 text-[13px] text-ink-2">{patternText(s.weekdays, all)}</div>
                      : <div className="mt-1 text-[13px] text-ink-2">{tr('Company work week')} · {weekText(week)}</div>}
                    {upcoming.map((v) => (
                      <div key={v.effective_from} className="mt-1.5"><Chip tone="amber" icon={<CalendarClock className="size-3" />}>{tr('Changes on {date}', { date: fmt.day(v.effective_from!) })}</Chip></div>
                    ))}
                  </div>
                  <ShiftBar timetables={s.timetables} />
                  <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setShift(s)}>{tr('Edit')}</Button>
                </div>
              );
            })}
          </div>
        </Section>
        <Section title={tr('Sessions (timetables)')} description={tr('Check-in window, grace period, check-out window and unpaid break for each block. A session that ends at or before its start runs overnight.')} actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setTt({ checkin_opens_before: 60, late_grace_minutes: 10, checkout_closes_after: 240, require_checkout: true, break_minutes: 0 })}>{tr('New session')}</Button>}>
          <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
            {all.map((t) => (
              <button key={t.id} onClick={() => setTt(t)} className="bg-surface p-5 text-left hover:bg-subtle/60">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold text-ink">{overnight(t) ? <Moon className="size-4 text-indigo-500" /> : <Clock3 className="size-4 text-brand-500" />}{tr(t.name)}</span>
                  <Pencil className="size-3.5 text-muted" />
                </div>
                <div className="mt-2 text-2xl font-semibold text-ink tabular-nums">{t.start_time.slice(0, 5)} – {t.end_time.slice(0, 5)}{overnight(t) && <span className="ml-1.5 text-sm font-medium text-indigo-600">{tr('next day')}</span>}</div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  <Chip>{tr('Opens {n}m early', { n: t.checkin_opens_before })}</Chip>
                  <Chip tone="amber">{tr('Late after {n}m', { n: t.late_grace_minutes })}</Chip>
                  <Chip>{t.require_checkout ? tr('Check-out until +{n}m', { n: t.checkout_closes_after }) : tr('No check-out')}</Chip>
                  {t.break_minutes > 0 && <Chip tone="gray" icon={<Coffee className="size-3" />}>{tr('{n}m unpaid break', { n: t.break_minutes })}</Chip>}
                </div>
              </button>
            ))}
          </div>
        </Section>
      </div>
      {tt && <TimetableModal t={tt} onClose={() => setTt(null)} />}
      {shift && <ShiftModal s={shift} all={all} week={week} onClose={() => setShift(null)} />}
    </div>
  );
}

function TimetableModal({ t, onClose }: { t: Partial<Timetable>; onClose: () => void }) {
  const [f, setF] = useState({ name: t.name ?? '', start_time: t.start_time?.slice(0, 5) ?? '08:00', end_time: t.end_time?.slice(0, 5) ?? '12:00', break_minutes: t.break_minutes ?? 0, checkin_opens_before: t.checkin_opens_before ?? 60, late_grace_minutes: t.late_grace_minutes ?? 10, checkout_closes_after: t.checkout_closes_after ?? 240, require_checkout: t.require_checkout ?? true });
  const save = useAction(() => api(t.id ? `/timetables/${t.id}` : '/timetables', { method: t.id ? 'PATCH' : 'POST', body: f }), { success: tr('Session saved.'), invalidate: [['timetables'], ['shifts']], onSuccess: onClose });
  const remove = useAction(() => api(`/timetables/${t.id}`, { method: 'DELETE' }), { success: tr('Session removed.'), invalidate: [['timetables'], ['shifts']], onSuccess: onClose });
  const night = overnight(f);
  return (
    <Modal open onClose={onClose} title={t.id ? tr('Edit {name}', { name: tr(t.name ?? '') }) : tr('New session')} footer={<>{t.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => confirm(tr('Remove this session?')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}<Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Name')} className="sm:col-span-2" error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Morning')} /></Field>
        <Field label={tr('Starts')} error={fieldError(save.error, 'start_time')}><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
        <Field label={tr('Ends')} error={fieldError(save.error, 'end_time')} hint={night ? tr('Ends the next morning: an overnight session. It counts on the day it starts.') : undefined}><Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></Field>
        <Field label={tr('Unpaid break (minutes)')} className="sm:col-span-2" error={fieldError(save.error, 'break_minutes')} hint={tr('Taken off worked time when the person was there at the middle of the session, e.g. a lunch hour in 08:00–17:00.')}><Input type="number" min={0} max={240} value={f.break_minutes} onChange={(e) => setF({ ...f, break_minutes: Number(e.target.value) })} /></Field>
        <Field label={tr('Check-in opens (min before)')}><Input type="number" min={0} value={f.checkin_opens_before} onChange={(e) => setF({ ...f, checkin_opens_before: Number(e.target.value) })} /></Field>
        <Field label={tr('Late after (grace, min)')}><Input type="number" min={0} value={f.late_grace_minutes} onChange={(e) => setF({ ...f, late_grace_minutes: Number(e.target.value) })} /></Field>
        <Field label={tr('Check-out allowed until (min after end)')} className="sm:col-span-2" hint={tr("Capped at the next session's start.")}><Input type="number" min={0} value={f.checkout_closes_after} onChange={(e) => setF({ ...f, checkout_closes_after: Number(e.target.value) })} /></Field>
        <div className="sm:col-span-2"><Toggle checked={f.require_checkout} onChange={(v) => setF({ ...f, require_checkout: v })} label={tr('Require check-out')} description={tr('If off, only a check-in is needed for this session.')} /></div>
      </div>
    </Modal>
  );
}

function ShiftModal({ s, all, week, onClose }: { s: Partial<Shift>; all: Timetable[]; week: CompanyWeek; onClose: () => void }) {
  const initialIds = (s.timetables ?? []).map((t) => t.id);
  const [f, setF] = useState({ name: s.name ?? '', color: s.color ?? '#2F6BFF', is_default: s.is_default ?? false, timetable_ids: initialIds });
  const [pattern, setPattern] = useState<WeekPattern | null>(s.weekdays ?? null);
  const [when, setWhen] = useState({ from: iso(new Date()), reason: '' });
  const chosen = all.filter((t) => f.timetable_ids.includes(t.id));
  // The hours themselves changed (not just the name or colour): ask from when.
  const hoursChanged = !!s.id && (JSON.stringify([...f.timetable_ids].sort()) !== JSON.stringify([...initialIds].sort()) || JSON.stringify(pattern) !== JSON.stringify(s.weekdays ?? null));
  const body = () => ({
    ...f,
    weekdays: pattern && Object.fromEntries(Object.entries(pattern).map(([d, ids]) => [d, ids.filter((id) => f.timetable_ids.includes(id))])),
    ...(hoursChanged ? { effective_from: when.from, change_reason: when.reason || null } : {}),
  });
  const save = useAction(() => api(s.id ? `/shifts/${s.id}` : '/shifts', { method: s.id ? 'PATCH' : 'POST', body: body() }), { success: tr('Shift saved.'), invalidate: [['shifts'], ['grid'], ['monthly'], ['daily'], ['dashboard']], onSuccess: onClose });
  const remove = useAction(() => api(`/shifts/${s.id}`, { method: 'DELETE' }), { success: tr('Shift removed.'), invalidate: [['shifts']], onSuccess: onClose });
  // Starts from the company work week (full days, mornings, afternoons, weekend), then each day can be changed.
  const usePattern = (on: boolean) => setPattern(on ? Object.fromEntries(WEEK.flatMap((d) => {
    const kind = dayKind(week, d);
    return kind === 'weekend' || !f.timetable_ids.length ? [] : [[String(d), kind === 'full' ? [...f.timetable_ids] : partOf(f.timetable_ids, all, kind === 'morning')]];
  })) : null);
  const toggleDay = (d: number, id: number, on: boolean) => setPattern((p) => {
    const cur = p?.[String(d)] ?? [];
    const next = { ...(p ?? {}), [String(d)]: on ? [...cur, id] : cur.filter((x) => x !== id) };
    if (next[String(d)].length === 0) delete next[String(d)];
    return next;
  });
  return (
    <Modal open onClose={onClose} width={640} title={s.id ? tr('Edit {name}', { name: tr(s.name ?? '') }) : tr('New shift')} footer={<>{s.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => confirm(tr('Remove this shift?')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}<Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save shift')}</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label={tr('Name')} error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Standard 08:00–17:00')} /></Field>
          <Field label={tr('Colour')}><Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="p-1" /></Field>
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-2">{tr('Sessions in this shift')}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {all.map((t) => <Card key={t.id} className="px-3 py-2.5"><Checkbox checked={f.timetable_ids.includes(t.id)} onChange={(v) => setF({ ...f, timetable_ids: v ? [...f.timetable_ids, t.id] : f.timetable_ids.filter((x) => x !== t.id) })} label={<span><b className="font-semibold text-ink">{tr(t.name)}</b> <span className="text-muted">{t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}{overnight(t) ? ` ${tr('(+1 day)')}` : ''}</span></span>} /></Card>)}
          </div>
          {fieldError(save.error, 'timetable_ids') && <div className="mt-1 text-xs text-red-600">{fieldError(save.error, 'timetable_ids')}</div>}
        </div>
        {chosen.length > 0 && <ShiftBar timetables={chosen} />}

        <div className="rounded-xl border border-line p-4">
          <Toggle checked={pattern !== null} onChange={usePattern} label={tr('Different sessions per weekday')} description={tr('For example full days Monday to Friday and Saturday mornings. Days without sessions are rest days; the company weekend does not apply to this shift.')} />
          {pattern === null && <div className="mt-2 text-[13px] text-muted">{tr('Now follows the company work week')}: {weekText(week)}</div>}
          {pattern !== null && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-[12px] text-muted"><th className="py-1 pr-3 text-left font-medium" />{chosen.map((t) => <th key={t.id} className="px-2 py-1 text-center font-medium">{tr(t.name)}</th>)}</tr></thead>
                <tbody>
                  {WEEK.map((d) => (
                    <tr key={d} className="border-t border-line">
                      <td className={cx('py-2 pr-3 font-medium', (pattern[String(d)] ?? []).length ? 'text-ink' : 'text-muted')}>{dayName(d)}{(pattern[String(d)] ?? []).length ? '' : ` · ${tr('rest day')}`}</td>
                      {chosen.map((t) => (
                        <td key={t.id} className="px-2 py-2 text-center"><Checkbox checked={(pattern[String(d)] ?? []).includes(t.id)} onChange={(v) => toggleDay(d, t.id, v)} label={<span className="sr-only">{dayName(d)} {tr(t.name)}</span>} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {fieldError(save.error, 'weekdays') && <div className="mt-1 text-xs text-red-600">{fieldError(save.error, 'weekdays')}</div>}
            </div>
          )}
        </div>

        {hoursChanged && (
          <div className="grid gap-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:grid-cols-2 dark:border-amber-500/30 dark:bg-amber-500/10">
            <Field label={tr('Takes effect on')} hint={tr('Days before keep the old hours in reports.')} error={fieldError(save.error, 'effective_from')}>
              <Input type="date" value={when.from} onChange={(e) => setWhen({ ...when, from: e.target.value })} />
            </Field>
            <Field label={tr('Reason (optional)')}><Input value={when.reason} onChange={(e) => setWhen({ ...when, reason: e.target.value })} placeholder={tr('e.g. Half days in December')} /></Field>
          </div>
        )}
        <Toggle checked={f.is_default} onChange={(v) => setF({ ...f, is_default: v })} label={tr('Company default')} description={tr('Used for anyone without a department or personal shift.')} />
      </div>
    </Modal>
  );
}
