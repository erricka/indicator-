import { useQuery } from '@tanstack/react-query';
import { CloudDownload, Flag, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Chip, Empty, Field, Input, Modal, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useTenantUser } from '@/lib/auth';
import { fmt, parse } from '@/lib/format';
import { fieldError, useAction } from '@/lib/hooks';
import type { Holiday } from '@/lib/types';
import { tr, formatDate, lang } from '@/lib/i18n';

export function HolidaysPage() {
  const me = useTenantUser();
  const [year, setYear] = useState(new Date().getFullYear());
  const [editing, setEditing] = useState<Partial<Holiday> | null>(null);
  const list = useQuery({ queryKey: ['holidays', year], queryFn: () => api<{ data: Holiday[] }>('/holidays', { query: { year } }).then((r) => r.data) });
  const importer = useAction(() => api<{ imported: number }>('/holidays/import', { method: 'POST', body: { year, country_code: me.tenant.country_code } }), { success: (r) => tr('Imported {n} public holidays for {year}.', { n: r.imported, year }), invalidate: [['holidays'], ['grid'], ['dashboard']] });
  const byMonth = (list.data ?? []).reduce<Record<number, Holiday[]>>((acc, h) => ((acc[parse(h.date).getMonth()] ??= []).push(h), acc), {});
  const upcoming = (list.data ?? []).find((h) => h.date >= new Date().toISOString().slice(0, 10));

  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Public Holidays')}
        subtitle={tr('Holidays are never counted as absences. Import the official list for your country, then add company days off.')}
        actions={
          <>
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28">{[-1, 0, 1].map((d) => <option key={d} value={new Date().getFullYear() + d}>{new Date().getFullYear() + d}</option>)}</Select>
            <Button icon={<CloudDownload className="size-4" />} loading={importer.isPending} onClick={() => importer.mutate(undefined)}>{tr('Import {country} {year}', { country: me.tenant.country_code, year })}</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ date: `${year}-01-01`, type: 'company' })}>{tr('Add day')}</Button>
          </>
        }
      />
      {upcoming && (
        <Card className="mx-4 mb-4 flex items-center gap-4 bg-gradient-to-r from-brand-500 to-brand-700 p-5 text-white sm:mx-6">
          <span className="grid size-11 place-items-center rounded-xl bg-white/15"><Flag className="size-5" /></span>
          <div>
            <div className="text-sm text-white/75">{tr('Next holiday')}</div>
            <div className="text-lg font-semibold">{upcoming.name} · {fmt.dayLong(upcoming.date)}</div>
          </div>
        </Card>
      )}
      <div className="grid gap-4 px-4 sm:px-6 md:grid-cols-2 xl:grid-cols-3">
        {list.data?.length === 0 && <Card className="md:col-span-2 xl:col-span-3"><Empty icon={<Flag className="size-5" />} title={`No holidays for ${year}`} body={tr('Import the official list with one click.')} /></Card>}
        {Object.entries(byMonth).map(([m, items]) => (
          <Card key={m} className="overflow-hidden">
            <div className="border-b border-line bg-subtle px-5 py-3 text-sm font-semibold text-ink">{formatDate(new Date(year, Number(m), 1), { month: 'long' })}</div>
            <ul className="divide-y divide-line">
              {items.map((h) => (
                <li key={h.id} className="group flex items-center gap-4 px-5 py-3">
                  <div className="w-12 text-center">
                    <div className="text-xl font-semibold text-ink">{parse(h.date).getDate()}</div>
                    <div className="text-[11px] font-medium text-muted uppercase">{formatDate(parse(h.date), { weekday: 'short' })}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-ink">{lang === 'km' && h.local_name ? h.local_name : h.name}</div>
                    {h.local_name && h.local_name !== h.name && <div className="truncate text-[13px] text-muted">{h.local_name}</div>}
                  </div>
                  <Chip tone={h.type === 'company' ? 'purple' : 'blue'}>{h.type === 'company' ? tr('Company') : tr('Public')}</Chip>
                  <button className="rounded-lg p-1.5 text-muted opacity-0 group-hover:opacity-100 hover:bg-subtle" onClick={() => setEditing(h)} aria-label={tr('Edit')}><Pencil className="size-4" /></button>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {editing && <HolidayModal h={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function HolidayModal({ h, onClose }: { h: Partial<Holiday>; onClose: () => void }) {
  const [f, setF] = useState({ date: h.date ?? '', name: h.name ?? '', local_name: h.local_name ?? '', type: h.type ?? 'company' });
  const save = useAction(() => api(h.id ? `/holidays/${h.id}` : '/holidays', { method: h.id ? 'PATCH' : 'POST', body: { ...f, local_name: f.local_name || null } }), { success: tr('Holiday saved.'), invalidate: [['holidays'], ['grid']], onSuccess: onClose });
  const remove = useAction(() => api(`/holidays/${h.id}`, { method: 'DELETE' }), { success: tr('Holiday removed.'), invalidate: [['holidays'], ['grid']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={h.id ? tr('Edit holiday') : tr('Add holiday')} footer={<>{h.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => remove.mutate(undefined)}>{tr('Remove')}</Button>}<Button onClick={onClose}>{tr('Cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Date')} error={fieldError(save.error, 'date')}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={tr('Type')}><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="public">{tr('Public holiday')}</option><option value="company">{tr('Company day off')}</option></Select></Field>
        <Field label={tr('Name')} className="sm:col-span-2" error={fieldError(save.error, 'name')}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tr('Water Festival')} /></Field>
        <Field label={tr('Local name')} className="sm:col-span-2"><Input value={f.local_name} onChange={(e) => setF({ ...f, local_name: e.target.value })} placeholder="ពិធីបុណ្យអុំទូក" /></Field>
      </div>
    </Modal>
  );
}
