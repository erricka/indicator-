import { useQuery } from '@tanstack/react-query';
import { Crosshair, Link2, MapPin, Pencil, Plus, Printer, QrCode, RefreshCw, Trash2, Wifi } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { Button, Card, Chip, Empty, Field, Input, Modal, PageHeader, Textarea, Toggle, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { errorText, fieldError, useAction, useSites } from '@/lib/hooks';
import type { Location as Site } from '@/lib/types';
import { tr } from '@/lib/i18n';

function MapPreview({ lat, lng, radius, className }: { lat: number | null; lng: number | null; radius: number; className?: string }) {
  if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
    return <div className={`grid place-items-center bg-subtle text-sm text-muted ${className}`}>{tr('Set coordinates to preview')}</div>;
  }
  const d = Math.max(radius * 3, 300) / 111320;
  const bbox = [lng - d * 1.6, lat - d, lng + d * 1.6, lat + d].join(',');
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <iframe title={tr('Map')} className="pointer-events-none h-full w-full border-0 grayscale-[30%]" src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`} loading="lazy" />
      <div className="pointer-events-none absolute top-1/2 left-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand-500/70 bg-brand-500/15" style={{ width: `${Math.min(80, (radius / (Math.max(radius * 3, 300) * 2)) * 100 * 1.6)}%` }} />
    </div>
  );
}

export function SitesPage() {
  const sites = useSites();
  const [editing, setEditing] = useState<Partial<Site> | null>(null);
  const [qr, setQr] = useState<Site | null>(null);
  return (
    <div className="pb-10">
      <PageHeader
        title={tr('Work Sites')}
        subtitle={tr('Where people may check in: a GPS circle, office Wi-Fi / IP ranges, or a QR poster at the door.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ kind: 'circle', radius_meters: 150, ip_ranges: [], active: true })}>{tr('Add site')}</Button>}
      />
      <div className="grid gap-4 px-4 sm:px-6 md:grid-cols-2 2xl:grid-cols-3">
        {sites.data?.length === 0 && <Card className="md:col-span-2"><Empty icon={<MapPin className="size-5" />} title={tr('No work sites yet')} body={tr('Add your office so staff can check in inside the geofence.')} /></Card>}
        {sites.data?.map((s) => (
          <Card key={s.id} className="overflow-hidden">
            <MapPreview lat={s.latitude} lng={s.longitude} radius={s.radius_meters} className="h-44 border-b border-line" />
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[16px] font-semibold text-ink">{s.name}</span>
                    {s.code && <span className="text-xs font-semibold text-muted">{s.code}</span>}
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted">{s.address ?? `${s.latitude?.toFixed(5)}, ${s.longitude?.toFixed(5)}`}</div>
                </div>
                <Chip tone={s.active ? 'green' : 'gray'}>{s.active ? tr('Active') : tr('Off')}</Chip>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Chip icon={<Crosshair className="size-3.5" />}>{s.radius_meters} m radius</Chip>
                <Chip icon={<Wifi className="size-3.5" />}>{s.ip_ranges.length ? `${s.ip_ranges.length} IP range${s.ip_ranges.length > 1 ? 's' : ''}` : tr('No IP ranges')}</Chip>
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(s)}>{tr('Edit')}</Button>
                <Button size="sm" icon={<QrCode className="size-3.5" />} onClick={() => setQr(s)}>{tr('QR poster')}</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
      {editing && <SiteModal site={editing} onClose={() => setEditing(null)} />}
      {qr && <QrModal site={qr} onClose={() => setQr(null)} />}
    </div>
  );
}

function SiteModal({ site, onClose }: { site: Partial<Site>; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: site.name ?? '', code: site.code ?? '', address: site.address ?? '', latitude: site.latitude?.toString() ?? '', longitude: site.longitude?.toString() ?? '',
    radius_meters: site.radius_meters ?? 150, ip_ranges: (site.ip_ranges ?? []).join('\n'), active: site.active ?? true,
  });
  const body = (f = form) => ({
    name: f.name, code: f.code || null, address: f.address || null, kind: 'circle', latitude: f.latitude ? Number(f.latitude) : null, longitude: f.longitude ? Number(f.longitude) : null,
    radius_meters: Number(f.radius_meters), ip_ranges: f.ip_ranges.split(/[\n,]/).map((x) => x.trim()).filter(Boolean), active: f.active,
  });
  const [mapLink, setMapLink] = useState('');
  const readLink = () => api<{ data: { latitude: number; longitude: number; name: string | null } }>('/locations/map-link', { method: 'POST', body: { url: mapLink } }).then((r) => r.data);
  const save = useAction(async () => {
    // A link pasted without pressing "Use link" still sets the position.
    let f = form;
    if (mapLink.trim() && (!form.latitude || !form.longitude)) {
      const p = await readLink();
      f = { ...form, latitude: p.latitude.toFixed(7), longitude: p.longitude.toFixed(7), name: form.name || p.name || '' };
      setForm(f);
    }
    return api(site.id ? `/locations/${site.id}` : '/locations', { method: site.id ? 'PATCH' : 'POST', body: body(f) });
  }, { success: tr('Site saved.'), invalidate: [['locations']], onSuccess: onClose });
  const remove = useAction(() => api(`/locations/${site.id}`, { method: 'DELETE' }), { success: tr('Site removed.'), invalidate: [['locations']], onSuccess: onClose });
  const fromMap = useAction(
    readLink,
    {
      success: tr('Position taken from the map link.'),
      onSuccess: (p) => setForm((f) => ({ ...f, latitude: p.latitude.toFixed(7), longitude: p.longitude.toFixed(7), name: f.name || p.name || '' })),
    },
  );
  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })),
      () => toast('error', tr('Location permission was denied.')),
      { enableHighAccuracy: true },
    );
  return (
    <Modal
      open
      onClose={onClose}
      width={720}
      title={site.id ? tr('Edit {name}', { name: site.name ?? '' }) : tr('Add work site')}
      footer={
        <>
          {site.id && <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" />} onClick={() => confirm(tr('Remove this site?')) && remove.mutate(undefined)}>{tr('Remove')}</Button>}
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>{tr('Save site')}</Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_260px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Name')} error={fieldError(save.error, 'name')} className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr('Phnom Penh Head Office')} /></Field>
          <Field label={tr('Code')}><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="PP" /></Field>
          <Field label={tr('Address')}><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label={tr('Latitude')} error={fieldError(save.error, 'latitude')}><Input value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} placeholder="11.5564" /></Field>
          <Field label={tr('Longitude')} error={fieldError(save.error, 'longitude')}><Input value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} placeholder="104.9282" /></Field>
          <Field label={tr('Google Maps link')} className="sm:col-span-2" hint={tr('In Google Maps, open the place, tap Share and copy the link. Short links work too.')} error={errorText(fromMap.error)}>
            <div className="flex gap-2">
              <Input value={mapLink} onChange={(e) => setMapLink(e.target.value)} placeholder="https://maps.app.goo.gl/…" icon={<Link2 className="size-4" />} className="flex-1" />
              <Button loading={fromMap.isPending} disabled={!mapLink.trim()} onClick={() => fromMap.mutate(undefined)}>{tr('Use link')}</Button>
            </div>
          </Field>
          <div className="sm:col-span-2"><Button size="sm" icon={<Crosshair className="size-4" />} onClick={locate}>{tr('Use my current location')}</Button></div>
          <Field label={`Check-in radius · ${form.radius_meters} m`} className="sm:col-span-2" hint={tr('People must be inside this circle (allowing for GPS accuracy).')}>
            <input type="range" min={20} max={1000} step={10} value={form.radius_meters} onChange={(e) => setForm({ ...form, radius_meters: Number(e.target.value) })} className="accent-brand-500" />
          </Field>
          <Field label={tr('Office IP ranges')} className="sm:col-span-2" hint={tr('One per line, e.g. 203.0.113.0/24 — used when check-in by Wi-Fi/IP is allowed.')} error={fieldError(save.error, 'ip_ranges.0')}>
            <Textarea value={form.ip_ranges} onChange={(e) => setForm({ ...form, ip_ranges: e.target.value })} placeholder="203.0.113.0/24" />
          </Field>
          <div className="sm:col-span-2"><Toggle checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label={tr('Active')} description={tr('Inactive sites are ignored at check-in.')} /></div>
        </div>
        <MapPreview lat={form.latitude ? Number(form.latitude) : null} lng={form.longitude ? Number(form.longitude) : null} radius={form.radius_meters} className="h-64 rounded-2xl border border-line md:h-full" />
      </div>
    </Modal>
  );
}

function QrModal({ site, onClose }: { site: Site; onClose: () => void }) {
  const [rotate, setRotate] = useState(0);
  const qr = useQuery({ queryKey: ['site-qr', site.id, rotate], queryFn: () => api<{ payload: string }>(`/locations/${site.id}/qr`, { query: { rotate: rotate > 0 ? 1 : undefined } }) });
  const print = () => {
    const svg = document.getElementById('site-qr')?.outerHTML ?? '';
    const w = window.open('', '_blank', 'width=600,height=800');
    w?.document.write(`<html><head><title>${site.name} QR</title></head><body style="font-family:sans-serif;text-align:center;padding:40px"><h1 style="margin:0 0 8px">{tr('Scan to check in')}</h1><p style="color:#555;margin:0 0 32px">${site.name}</p>${svg.replace(/width="\d+"/, 'width="420"').replace(/height="\d+"/, 'height="420"')}<p style="color:#888;margin-top:24px">{tr('Open KHCOLO Atten → Check in → Scan QR')}</p><script>setTimeout(()=>print(),300)</script></body></html>`);
  };
  return (
    <Modal open onClose={onClose} width={440} title={tr('QR check-in poster')} description={site.name}
      footer={<><Button icon={<RefreshCw className="size-4" />} onClick={() => confirm(tr('Generate a new code? Printed posters stop working.')) && setRotate((r) => r + 1)}>{tr('New code')}</Button><Button variant="primary" icon={<Printer className="size-4" />} onClick={print}>{tr('Print')}</Button></>}>
      <div className="flex flex-col items-center">
        <div className="rounded-2xl border border-line bg-white p-5">{qr.data ? <QRCodeSVG id="site-qr" value={qr.data.payload} size={240} level="M" /> : <div className="size-[240px] animate-pulse rounded-lg bg-subtle" />}</div>
        <p className="mt-4 text-center text-sm text-muted">{tr("Stick this at the entrance. When the company uses QR verification, staff scan it to prove they're on site.")}</p>
      </div>
    </Modal>
  );
}
