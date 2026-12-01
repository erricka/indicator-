import { useQuery } from '@tanstack/react-query';
import { Camera, History, MapPin, Pencil, Plus, Search, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import { useState } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Avatar, Button, Card, Chip, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, useToast } from '@/components/ui';
import { api, blobUrl } from '@/lib/api';
import { fmt, iso } from '@/lib/format';
import { fieldError, useAction, useTimetables } from '@/lib/hooks';
import type { AdminPunch, Employee } from '@/lib/types';
import { tr, locale } from '@/lib/i18n';

type Audit = { id: number; employee_id: number; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; created_at: string; actor: { id: number; name: string } | null };
const VERIFY: Record<string, { label: string; icon: React.ReactNode }> = {
  gps: { label: 'GPS', icon: <MapPin className="size-3.5" /> },
  ip: { label: tr('Office IP'), icon: <Wifi className="size-3.5" /> },
  qr: { label: 'QR', icon: <ShieldCheck className="size-3.5" /> },
};

export function CheckinsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'punches' | 'audit'>('punches');
  const [date, setDate] = useState(() => iso(new Date()));
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<AdminPunch | 'new' | null>(null);
  const [remove, setRemove] = useState<AdminPunch | null>(null);
  const punches = useQuery({ queryKey: ['punches', date], queryFn: () => api<{ data: AdminPunch[] }>('/punches', { query: { from: date, to: date } }).then((r) => r.data) });
  const audits = useQuery({ queryKey: ['audits'], enabled: tab === 'audit', queryFn: () => api<{ data: Audit[] }>('/punches/audits').then((r) => r.data) });
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Employee[] }>('/employees', { query: { per_page: 200 } }).then((r) => r.data) });
  const term = search.toLowerCase();
  const rows = (punches.data ?? []).filter((p) => !term || p.user?.name.toLowerCase().includes(term) || p.user?.employee_code.toLowerCase().includes(term));
  const nameOf = (id: number) => people.data?.find((p) => p.id === id)?.name ?? `#${id}`;
  const selfie = async (p: AdminPunch) => {
    try {
      window.open(await blobUrl(`/punches/${p.id}/selfie`), '_blank');
    } catch {
      toast('error', tr('Could not load the selfie.'));
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Check-in Control')}
        subtitle={tr('Every punch with how it was verified. Fix mistakes here — each change needs a reason and is kept in the audit log.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>{tr('Add punch')}</Button>}
      />
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'punches', label: tr('Punches') }, { value: 'audit', label: tr('Audit log') }]} />
        {tab === 'punches' && (
          <div className="ml-auto flex gap-2">
            <Input icon={<Search className="size-4" />} placeholder={tr('Search people')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
            <DatePicker value={date} onChange={setDate} />
          </div>
        )}
      </div>

      {tab === 'punches' ? (
        <Card className="mx-4 overflow-hidden sm:mx-6">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-subtle text-[13px] text-ink-2">
                <tr>{[tr('Employee'), tr('Session'), tr('Punch'), tr('Status'), tr('Verified by'), tr('Site'), tr('Device / IP'), ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {punches.isLoading && [0, 1, 2, 3].map((i) => <tr key={i}><td colSpan={8} className="px-4 py-2"><Skeleton className="h-10" /></td></tr>)}
                {rows.map((p) => (
                  <tr key={p.id} className="border-t border-line hover:bg-subtle/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={p.user?.name ?? '?'} size={32} />
                        <div><div className="font-medium text-ink">{p.user?.name}</div><div className="text-xs text-muted">{p.user?.employee_code}</div></div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink-2">{p.session ?? tr('Extra')}</td>
                    <td className="px-4 py-3"><span className="font-semibold text-ink tabular-nums">{p.time}</span> <span className="text-muted">{p.type === 'in' ? 'in' : 'out'}</span></td>
                    <td className="px-4 py-3">
                      <Chip tone={p.status === 'normal' ? 'green' : p.status === 'late' || p.status === 'early' ? 'amber' : 'gray'} className="capitalize">
                        {p.status === 'normal' ? tr('On time') : p.status === 'late' ? `Late ${p.offset_minutes}m` : p.status === 'early' ? `Early ${Math.abs(p.offset_minutes)}m` : p.status.replace('_', ' ')}
                      </Chip>
                    </td>
                    <td className="px-4 py-3">
                      {p.source !== 'app' ? <Chip tone="blue" className="capitalize">{p.source}</Chip> : p.verified_by && VERIFY[p.verified_by] ? <Chip icon={VERIFY[p.verified_by].icon}>{VERIFY[p.verified_by].label}</Chip> : <Chip>{p.mode}</Chip>}
                    </td>
                    <td className="px-4 py-3 text-ink-2">
                      {p.site?.name ?? '—'}
                      {p.distance_meters !== null && <div className="text-xs text-muted">{p.distance_meters} m from centre{p.accuracy ? ` · ±${Math.round(p.accuracy)} m` : ''}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{p.ip ?? '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {p.has_selfie && <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Selfie')} onClick={() => selfie(p)}><Camera className="size-4" /></button>}
                        {p.latitude !== null && <a className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Open in Google Maps')} target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}><MapPin className="size-4" /></a>}
                        <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink" title={tr('Edit time')} onClick={() => setEdit(p)}><Pencil className="size-4" /></button>
                        <button className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-red-600" title={tr('Delete')} onClick={() => setRemove(p)}><Trash2 className="size-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!punches.isLoading && rows.length === 0 && <Empty icon={<MapPin className="size-5" />} title={`No punches on ${fmt.dayShort(date)}`} body={tr('Weekends and holidays are usually empty.')} />}
          </div>
        </Card>
      ) : (
        <Card className="mx-4 overflow-hidden sm:mx-6">
          {audits.data?.length === 0 && <Empty icon={<History className="size-5" />} title={tr('No changes yet')} body={tr('Edits, deletions and approved missed punches are recorded here.')} />}
          <ul className="divide-y divide-line">
            {audits.data?.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-4 px-5 py-4">
                <Chip tone={a.action === 'delete' ? 'red' : a.action === 'create' || a.action === 'correction' ? 'green' : 'amber'} className="capitalize">{a.action}</Chip>
                <div className="min-w-[240px] flex-1 text-sm">
                  <div className="font-medium text-ink">{tr("{actor} changed {name}'s attendance", { actor: a.actor?.name ?? tr('System'), name: nameOf(a.employee_id) })}</div>
                  <div className="mt-1 text-[13px] text-muted">
                    {summarise(a.before)} {a.before && a.after ? '→' : ''} {summarise(a.after)}
                  </div>
                  {a.reason && <div className="mt-1 text-[13px] text-ink-2">“{a.reason}”</div>}
                </div>
                <div className="text-xs text-muted">{new Date(a.created_at).toLocaleString(locale())}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {edit && <PunchModal punch={edit === 'new' ? null : edit} date={date} people={people.data ?? []} onClose={() => setEdit(null)} />}
      {remove && <DeleteModal punch={remove} onClose={() => setRemove(null)} />}
    </div>
  );
}

function summarise(v: Record<string, unknown> | null) {
  if (!v) return '';
  const at = typeof v.punched_at === 'string' ? new Date(v.punched_at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  return [v.work_date && String(v.work_date).slice(0, 10), v.type, at, v.status].filter(Boolean).join(' · ');
}

function PunchModal({ punch, date, people, onClose }: { punch: AdminPunch | null; date: string; people: Employee[]; onClose: () => void }) {
  const timetables = useTimetables();
  const [f, setF] = useState({ user_id: '', work_date: date, timetable_id: '', type: 'in', time: punch?.time ?? '08:00', reason: '' });
  const save = useAction(
    () => (punch ? api(`/punches/${punch.id}`, { method: 'PATCH', body: { time: f.time, reason: f.reason } }) : api('/punches', { method: 'POST', body: { ...f, user_id: Number(f.user_id), timetable_id: f.timetable_id ? Number(f.timetable_id) : null } })),
    { success: tr('Saved and logged.'), invalidate: [['punches'], ['audits'], ['grid'], ['dashboard']], onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={punch ? tr(punch.type === 'in' ? "Edit {name}'s check-in" : "Edit {name}'s check-out", { name: punch.user?.name ?? '' }) : tr('Add punch')} description={punch ? `${fmt.dayLong(punch.work_date)} · ${punch.session ?? tr('Extra')}` : tr('For someone who could not use the app.')}
      footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)} disabled={!f.reason.trim()}>{tr('Save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!punch && (
          <>
            <Field label={tr('Employee')} className="sm:col-span-2" error={fieldError(save.error, 'user_id')}><Select value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}><option value="">{tr('Choose…')}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.employee_code}</option>)}</Select></Field>
            <Field label={tr('Day')}><Input type="date" value={f.work_date} onChange={(e) => setF({ ...f, work_date: e.target.value })} /></Field>
            <Field label={tr('Session')}><Select value={f.timetable_id} onChange={(e) => setF({ ...f, timetable_id: e.target.value })}><option value="">{tr('Auto / extra')}</option>{timetables.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
            <Field label={tr('Type')}><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="in">{tr('Check in')}</option><option value="out">{tr('Check out')}</option></Select></Field>
          </>
        )}
        <Field label={tr('Time')} error={fieldError(save.error, 'time')}><Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label={tr('Reason (kept in the audit log)')} className="sm:col-span-2" error={fieldError(save.error, 'reason')}><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr('Phone was broken; confirmed with supervisor.')} /></Field>
      </div>
    </Modal>
  );
}

function DeleteModal({ punch, onClose }: { punch: AdminPunch; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const del = useAction(() => api(`/punches/${punch.id}`, { method: 'DELETE', body: { reason } }), { success: tr('Punch deleted and logged.'), invalidate: [['punches'], ['audits'], ['grid']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={tr('Delete punch')} description={`${punch.user?.name} · ${punch.time} ${punch.type}`} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="danger" disabled={!reason.trim()} loading={del.isPending} onClick={() => del.mutate(undefined)}>{tr('Delete')}</Button></>}>
      <Field label={tr('Reason')}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Duplicate punch')} /></Field>
    </Modal>
  );
}
