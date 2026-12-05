import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, CircleCheck, Clock3, FileClock, Hourglass, Plane, TimerOff, UserPlus, Users, UserX } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { STATUS_META } from '@/components/attendance';
import { Avatar, Button, Card, Chip, cx, Empty, PageHeader, Skeleton, StatCard } from '@/components/ui';
import { api } from '@/lib/api';
import { useTenantUser } from '@/lib/auth';
import { addDays, fmt, iso } from '@/lib/format';
import { usePendingCounts } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import type { Dashboard, GridRow, LeaveRequest, Paged } from '@/lib/types';
import { tr } from '@/lib/i18n';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? tr('Good morning') : h < 17 ? tr('Good afternoon') : tr('Good evening');
}

export function DashboardPage() {
  const me = useTenantUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const today = iso(new Date());
  const dash = useQuery({ queryKey: ['dashboard', today], queryFn: () => api<{ data: Dashboard }>('/dashboard').then((r) => r.data), refetchInterval: 60_000 });
  const from = iso(addDays(new Date(), -20));
  const trend = useQuery({ queryKey: ['trend', from, today], queryFn: () => api<{ data: GridRow[] }>('/reports/grid', { query: { from, to: today } }).then((r) => r.data) });
  const pending = usePendingCounts(can('requests.approve'));
  const leave = useQuery({
    queryKey: ['leave', 'approvals', 'preview'],
    enabled: can('requests.approve'),
    queryFn: () => api<Paged<LeaveRequest>>('/leave/requests', { query: { scope: 'approvals', per_page: 4 } }),
  });

  const t = dash.data?.totals;
  const days = (trend.data?.[0]?.days ?? []).map((d, i) => {
    const all = (trend.data ?? []).map((r) => r.days[i]);
    const count = (s: string[]) => all.filter((x) => s.includes(x.status)).length;
    return { date: d.date, working: all.some((x) => x.scheduled), present: count(['present', 'in_progress']), late: count(['late', 'early', 'incomplete']), leave: count(['leave']), absent: count(['absent']) };
  }).filter((d) => d.working).slice(-12);
  const max = Math.max(1, ...days.map((d) => d.present + d.late + d.leave + d.absent));

  return (
    <div className="pb-10">
      <PageHeader
        title={`${greeting()}, ${me.user.name.split(' ')[0]}`}
        subtitle={`${fmt.dayLong(today)} · ${me.tenant.name}`}
        actions={
          <>
            {can('staff.create') && <Button icon={<UserPlus className="size-4" />} onClick={() => navigate('/company/employees?new=1')}>{tr('Add employee')}</Button>}
            <Button variant="primary" onClick={() => navigate('/activities/attendance')} iconRight={<ArrowRight className="size-4" />}>{tr('Open attendance')}</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 md:grid-cols-3 xl:grid-cols-6 xl:gap-4">
        <StatCard icon={<Users className="size-[18px]" />} label={tr('Employees')} value={t ? t.active_employees : '—'} caption={tr('Active accounts')} />
        <StatCard icon={<CircleCheck className="size-[18px]" />} label={tr('Present')} value={t ? t.attended : '—'} caption={t && t.active_employees ? `${Math.round((t.attended / Math.max(1, t.active_employees - t.holiday - t.day_off)) * 100)}% of scheduled` : undefined} tone="#10b981" />
        <StatCard icon={<TimerOff className="size-[18px]" />} label={tr('Late')} value={t ? t.late : '—'} caption={tr('Checked in after grace')} tone="#f59e0b" />
        <StatCard icon={<Plane className="size-[18px]" />} label={tr('On leave')} value={t ? t.on_leave : '—'} caption={tr('Approved leave')} tone="#8b5cf6" />
        <StatCard icon={<UserX className="size-[18px]" />} label={tr('Absent')} value={t ? t.absent : '—'} caption={tr('Without informing')} tone="#ef4444" />
        <StatCard icon={<Hourglass className="size-[18px]" />} label={tr('Not yet in')} value={t ? t.not_yet : '—'} caption={tr('Shift not started / late')} />
      </div>

      <div className="mt-6 grid gap-4 px-4 sm:px-6 xl:grid-cols-[1.6fr_1fr]">
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold text-ink">{tr('Attendance overview')}</h2>
              <p className="text-[13px] text-muted">{tr('Last {n} working days · weekends and holidays skipped', { n: days.length })}</p>
            </div>
            <div className="flex flex-wrap gap-3 text-[13px] text-muted">
              {[['bg-emerald-500', tr('On time')], ['bg-amber-400', tr('Late / early')], ['bg-violet-500', tr('Leave')], ['bg-red-400', tr('Absent')]].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1.5"><span className={cx('size-2.5 rounded-sm', c)} />{l}</span>
              ))}
            </div>
          </div>
          {trend.isLoading ? (
            <Skeleton className="mt-6 h-56" />
          ) : (
            <div className="mt-6 flex h-56 items-end gap-2 sm:gap-3" role="img" aria-label={tr('Daily attendance for recent working days')}>
              {days.map((d) => (
                <div key={d.date} className="group relative flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <div className="pointer-events-none absolute bottom-full z-10 mb-1 hidden w-40 rounded-xl border border-line bg-surface p-2.5 text-xs shadow-pop group-hover:block">
                    <div className="mb-1 font-semibold text-ink">{fmt.dayShort(d.date)}</div>
                    <div className="text-muted">{tr('On time')} <b className="text-ink">{d.present}</b> {tr('· Late')} <b className="text-ink">{d.late}</b></div>
                    <div className="text-muted">{tr('Leave')} <b className="text-ink">{d.leave}</b> {tr('· Absent')} <b className="text-ink">{d.absent}</b></div>
                  </div>
                  <div className="flex w-full max-w-[38px] flex-col-reverse overflow-hidden rounded-lg" style={{ height: `${((d.present + d.late + d.leave + d.absent) / max) * 100}%` }}>
                    <div className="bg-emerald-500" style={{ flex: d.present }} />
                    <div className="bg-amber-400" style={{ flex: d.late }} />
                    <div className="bg-violet-500" style={{ flex: d.leave }} />
                    <div className="bg-red-400" style={{ flex: d.absent }} />
                  </div>
                  <div className={cx('text-[11px] font-medium', d.date === today ? 'text-brand-500' : 'text-muted')}>{fmt.day(d.date).split(' ')[0]}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">{tr('Waiting for you')}</h2>
            <Chip tone="amber">{tr('{n} pending', { n: (pending.data?.leave ?? 0) + (pending.data?.corrections ?? 0) + (pending.data?.overtime ?? 0) })}</Chip>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              [tr('Leave'), pending.data?.leave, '/activities/leave', <Plane key="l" className="size-4" />],
              [tr('Missed punch'), pending.data?.corrections, '/activities/missed', <FileClock key="m" className="size-4" />],
              [tr('Overtime'), pending.data?.overtime, '/activities/overtime', <Clock3 key="o" className="size-4" />],
            ].map(([label, n, to, icon]) => (
              <Link key={to as string} to={to as string} className="rounded-xl border border-line p-3 transition hover:border-brand-200 hover:bg-brand-50/50 dark:hover:bg-brand-500/5">
                <div className="text-muted">{icon}</div>
                <div className="mt-2 text-2xl font-semibold text-ink tabular-nums">{(n as number | undefined) ?? '—'}</div>
                <div className="text-xs text-muted">{label as string}</div>
              </Link>
            ))}
          </div>
          <div className="mt-4 space-y-2">
            {leave.data?.data.map((r) => (
              <Link to="/activities/leave" key={r.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-subtle">
                <Avatar name={r.user?.name ?? '?'} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{r.user?.name}</div>
                  <div className="truncate text-xs text-muted">{tr(r.type.name)} · {fmt.range(r.start_date, r.end_date)} · {fmt.days(r.days)}</div>
                </div>
                <ArrowRight className="size-4 text-muted" />
              </Link>
            ))}
            {leave.data && leave.data.data.length === 0 && <div className="py-6 text-center text-sm text-muted">{tr('No leave waiting for approval.')}</div>}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 px-4 sm:px-6 xl:grid-cols-[1.6fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-[17px] font-semibold text-ink">{tr('Checked in today')}</h2>
            <span className="text-[13px] text-muted">{tr('{n} people', { n: dash.data?.attendance.length ?? 0 })}</span>
          </div>
          <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
            {dash.data?.attendance.length === 0 && <Empty icon={<CalendarClock className="size-5" />} title={tr('Nobody has checked in yet')} body={tr('Check-ins appear here live as staff clock in from the app.')} />}
            <table className="w-full text-left text-sm">
              <tbody>
                {dash.data?.attendance.map((p) => {
                  const first = p.punches.find((x) => x.type === 'in');
                  const last = [...p.punches].reverse().find((x) => x.type === 'out');
                  const meta = STATUS_META[p.status];
                  return (
                    <tr key={p.user.id} className="border-b border-line last:border-0">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={p.user.name} size={34} />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-ink">{p.user.name}</div>
                            <div className="truncate text-xs text-muted">{p.user.position ?? p.user.department}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-muted">{tr('In')} <b className="font-semibold text-ink tabular-nums">{first?.time ?? '—'}</b></td>
                      <td className="hidden px-3 py-3 text-muted sm:table-cell">{tr('Out')} <b className="font-semibold text-ink tabular-nums">{last?.time ?? '—'}</b></td>
                      <td className="hidden px-3 py-3 text-muted md:table-cell">{first?.site ?? '—'}</td>
                      <td className="px-5 py-3 text-right"><Chip tone={meta.tone}>{meta.label}</Chip></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-[17px] font-semibold text-ink">{tr('Away today')}</h2>
            <span className="text-[13px] text-muted">{tr('{n} people', { n: dash.data?.away.length ?? 0 })}</span>
          </div>
          <div className="max-h-[420px] divide-y divide-line overflow-y-auto scrollbar-thin">
            {dash.data?.away.map((p) => {
              const meta = STATUS_META[p.status];
              return (
                <div key={p.user.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={p.user.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink">{p.user.name}</div>
                    <div className="truncate text-xs text-muted">{p.leave ? tr(p.leave.name) : (p.holiday ?? p.user.position)}</div>
                  </div>
                  <Chip tone={meta.tone}>{meta.label}</Chip>
                </div>
              );
            })}
            {dash.data?.away.length === 0 && <div className="px-5 py-10 text-center text-sm text-muted">{tr('Everyone scheduled is in. 🎉')}</div>}
          </div>
        </Card>
      </div>
    </div>
  );
}
