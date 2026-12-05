import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, BellRing, Database, RefreshCw, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Card, Chip, cx, PageHeader, Skeleton, StatCard, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';

type Company = {
  id: string; code: string; name: string; status: string; expired: boolean; expires_at: string | null; plan: string | null;
  max_employees: number | null; database_mb: number | null; employees: number | null; admins: number | null; devices: number | null;
  checkins_today: number | null; last_activity: string | null; error: string | null; push: { sent: number; failed: number; gone: number };
};
type Monitoring = {
  generated_at: string;
  totals: { companies: number; active: number; suspended: number; expired: number; employees: number; checkins_today: number; database_mb: number; central_mb: number | null; push_sent_7d: number; push_failed_7d: number; failed_setups: number };
  companies: Company[];
  failed_setups: { at: string; by: string | null; code: string; name: string; error: string }[];
};

const DAY = 86_400_000;

/** What needs the platform owner's attention for one company, worst first. */
function flags(c: Company): { tone: Tone; label: string }[] {
  const out: { tone: Tone; label: string }[] = [];
  if (c.error) out.push({ tone: 'red', label: tr('Database not reachable') });
  if (c.expired) out.push({ tone: 'red', label: tr('Expired') });
  else if (c.expires_at && new Date(c.expires_at).getTime() - Date.now() < 30 * DAY) out.push({ tone: 'amber', label: tr('Expires {date}', { date: fmt.day(c.expires_at) }) });
  if (c.status === 'suspended') out.push({ tone: 'amber', label: tr('Suspended') });
  if (c.max_employees && c.employees !== null && c.employees >= c.max_employees * 0.9) out.push({ tone: 'amber', label: tr('Near its seat limit') });
  const pushes = c.push.sent + c.push.failed;
  if (pushes >= 10 && c.push.failed / pushes > 0.2) out.push({ tone: 'red', label: tr('Push failing') });
  if (c.status === 'active' && !c.expired && (!c.last_activity || Date.now() - new Date(c.last_activity).getTime() > 7 * DAY)) out.push({ tone: 'gray', label: tr('No activity for 7 days') });
  return out;
}

export function MonitoringPage() {
  const navigate = useNavigate();
  const [fresh, setFresh] = useState(0);
  const q = useQuery({ queryKey: ['monitoring', fresh], queryFn: () => api<Monitoring>('/central/monitoring', { query: fresh ? { fresh: 1 } : {} }), placeholderData: (p) => p });
  const t = q.data?.totals;
  const companies = [...(q.data?.companies ?? [])].sort((a, b) => flags(b).length - flags(a).length || a.name.localeCompare(b.name));
  const failRate = t && t.push_sent_7d + t.push_failed_7d > 0 ? Math.round((t.push_failed_7d / (t.push_sent_7d + t.push_failed_7d)) * 100) : 0;

  return (
    <div className="mx-auto max-w-[1400px] pb-10">
      <PageHeader
        title={tr('Monitoring')}
        subtitle={q.data ? tr('How every company is doing. Updated {time}.', { time: fmt.ago(q.data.generated_at) }) : tr('How every company is doing.')}
        actions={<Button icon={<RefreshCw className={cx('size-4', q.isFetching && 'animate-spin')} />} onClick={() => setFresh((n) => n + 1)}>{tr('Refresh')}</Button>}
      />
      <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 xl:grid-cols-4">
        <StatCard icon={<Users className="size-[18px]" />} label={tr('Employees')} value={t?.employees ?? '—'} caption={t ? tr('{n} active companies of {total}', { n: t.active, total: t.companies }) : undefined} />
        <StatCard icon={<Activity className="size-[18px]" />} label={tr('Check-ins today')} value={t?.checkins_today ?? '—'} caption={tr('Across all companies')} />
        <StatCard icon={<Database className="size-[18px]" />} label={tr('Database size')} value={t ? `${t.database_mb} MB` : '—'} caption={t?.central_mb != null ? tr('Plus {mb} MB for the platform', { mb: t.central_mb }) : undefined} />
        <StatCard icon={<BellRing className="size-[18px]" />} label={tr('Push, last 7 days')} value={t ? `${t.push_sent_7d}` : '—'} caption={t ? tr('{n} failed ({p}%)', { n: t.push_failed_7d, p: failRate }) : undefined} tone={failRate > 20 ? 'text-red-600' : undefined} />
      </div>

      <Card className="mx-4 mt-4 overflow-hidden sm:mx-6">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead className="bg-subtle text-[13px] text-ink-2">
              <tr>
                <th className="px-4 py-3 font-medium">{tr('Company')}</th>
                <th className="px-4 py-3 font-medium">{tr('Needs attention')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Employees')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Check-ins today')}</th>
                <th className="px-4 py-3 font-medium">{tr('Last activity')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Phones')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Push sent / failed')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr('Database')}</th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading && [0, 1, 2].map((i) => <tr key={i}><td colSpan={8} className="px-4 py-2"><Skeleton className="h-10" /></td></tr>)}
              {companies.map((c) => {
                const f = flags(c);
                const seats = c.max_employees ? Math.min(1, (c.employees ?? 0) / c.max_employees) : null;
                return (
                  <tr key={c.id} onClick={() => navigate(`/platform/tenants/${c.id}`)} className="cursor-pointer border-t border-line hover:bg-subtle/50">
                    <td className="px-4 py-3"><div className="font-medium text-ink">{c.name}</div><div className="text-xs text-muted">{c.code}{c.plan ? ` · ${tr(c.plan[0].toUpperCase() + c.plan.slice(1))}` : ''}</div></td>
                    <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5">{f.length ? f.map((x) => <Chip key={x.label} tone={x.tone}>{x.label}</Chip>) : <Chip tone="green">{tr('Healthy')}</Chip>}</div></td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <div className="text-ink">{c.employees ?? '—'}{c.max_employees ? <span className="text-muted"> / {c.max_employees}</span> : null}</div>
                      {seats !== null && <div className="mt-1 ml-auto h-1 w-16 overflow-hidden rounded-full bg-subtle"><div className={cx('h-full rounded-full', seats >= 0.9 ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${seats * 100}%` }} /></div>}
                    </td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{c.checkins_today ?? '—'}</td>
                    <td className="px-4 py-3 text-ink-2">{c.last_activity ? fmt.ago(c.last_activity) : <span className="text-muted">{tr('Never')}</span>}</td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{c.devices ?? '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums"><span className="text-ink-2">{c.push.sent}</span> / <span className={c.push.failed ? 'font-semibold text-red-600' : 'text-muted'}>{c.push.failed}</span></td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{c.database_mb !== null ? `${c.database_mb} MB` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mx-4 mt-4 sm:mx-6">
        <div className="flex items-center gap-2 border-b border-line px-5 py-4 text-[15px] font-semibold text-ink"><AlertTriangle className="size-4 text-amber-500" /> {tr('Company setups that failed')}</div>
        {q.data?.failed_setups.length ? (
          <ul className="divide-y divide-line">
            {q.data.failed_setups.map((s, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-3 text-sm">
                <span className="font-medium text-ink">{s.name} <span className="text-muted">({s.code})</span></span>
                <span className="text-red-600">{s.error}</span>
                <span className="ml-auto text-xs text-muted">{fmt.ago(s.at)}{s.by ? ` · ${s.by}` : ''}</span>
              </li>
            ))}
          </ul>
        ) : <div className="px-5 py-6 text-sm text-muted">{tr('None. Every company was set up without problems.')}</div>}
      </Card>
    </div>
  );
}
