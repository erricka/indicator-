import { AlertCircle, CheckCircle2, Clock3, Coffee, MapPin, Smile, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { fmt } from '@/lib/format';
import type { Day, DayStatus, Punch } from '@/lib/types';
import { Chip, cx, KeyValue, type Tone } from './ui';

export const STATUS_META: Record<DayStatus, { label: string; tone: Tone }> = {
  present: { label: 'Present', tone: 'green' },
  late: { label: 'Late', tone: 'amber' },
  early: { label: 'Left early', tone: 'amber' },
  incomplete: { label: 'Missing punch', tone: 'amber' },
  in_progress: { label: 'Active', tone: 'teal' },
  absent: { label: 'Absent', tone: 'red' },
  not_yet: { label: 'Not yet in', tone: 'gray' },
  leave: { label: 'Leave', tone: 'purple' },
  holiday: { label: 'Holiday', tone: 'blue' },
  weekend: { label: 'Weekend', tone: 'gray' },
  day_off: { label: 'Day off', tone: 'gray' },
  rest_day_work: { label: 'Rest-day work', tone: 'blue' },
  upcoming: { label: '', tone: 'gray' },
};

export const isRestDay = (d: Day) => d.status === 'weekend' || d.status === 'holiday' || d.status === 'day_off';

/** The coloured chip shown in each grid cell, worded like the design (“8 Hours”, “4h 36m”, “Leave”). */
export function DayChip({ day }: { day: Day }) {
  const i = 'size-3.5';
  switch (day.status) {
    case 'present':
      return <Chip tone="green" icon={<CheckCircle2 className={i} />}>{fmt.hours(day.worked_minutes)}</Chip>;
    case 'late':
    case 'early':
    case 'incomplete':
      return <Chip tone="amber" icon={<AlertCircle className={i} />}>{day.worked_minutes > 0 ? fmt.hours(day.worked_minutes) : STATUS_META[day.status].label}</Chip>;
    case 'in_progress':
      return <Chip tone="teal">Active</Chip>;
    case 'absent':
      return <Chip tone="red" icon={<XCircle className={i} />}>Absent</Chip>;
    case 'not_yet':
      return <Chip tone="gray" icon={<Clock3 className={i} />}>Not yet</Chip>;
    case 'leave':
      return <Chip tone="purple" icon={<Smile className={i} />}>{day.leave?.part && day.leave.part !== 'full' ? 'Half leave' : 'Leave'}</Chip>;
    case 'rest_day_work':
      return <Chip tone="blue" icon={<CheckCircle2 className={i} />}>{fmt.hours(day.worked_minutes)}</Chip>;
    case 'holiday':
      return <span className="line-clamp-2 text-[12px] font-medium text-blue-700 dark:text-blue-300">{day.holiday}</span>;
    case 'day_off':
      return <span className="text-[12px] font-medium text-muted">Day off</span>;
    default:
      return null;
  }
}

export function PunchList({ punches }: { punches: Punch[] }) {
  if (punches.length === 0) return <div className="text-sm text-muted">No check-ins recorded.</div>;
  return (
    <ol className="relative space-y-3 border-l border-line pl-5">
      {punches.map((p, i) => (
        <li key={i} className="relative">
          <span className={cx('absolute top-1 -left-[25px] size-2.5 rounded-full ring-4 ring-surface', p.type === 'in' ? 'bg-emerald-500' : 'bg-brand-500')} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink tabular-nums">{p.time}</span>
            <span className="text-sm text-ink-2">{p.type === 'in' ? 'Check in' : 'Check out'}</span>
            {p.status !== 'normal' && <Chip tone={p.status === 'late' || p.status === 'early' ? 'amber' : 'gray'}>{p.status}</Chip>}
            {p.source !== 'app' && <Chip tone="blue">{p.source}</Chip>}
          </div>
          {p.site && (
            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted">
              <MapPin className="size-3" /> {p.site}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

export function DayDetail({ day, person }: { day: Day; person?: ReactNode }) {
  const meta = STATUS_META[day.status];
  return (
    <div className="space-y-5">
      {person}
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={meta.tone}>{meta.label || 'Scheduled'}</Chip>
        {day.shift && <Chip icon={<Coffee className="size-3.5" />}>{day.shift}</Chip>}
      </div>
      <KeyValue
        items={[
          ['Worked', fmt.hours(day.worked_minutes)],
          ['Late', day.late_count ? `${day.late_count}× · ${day.late_minutes} min` : '—'],
          ['Left early', day.early_count ? `${day.early_count}× · ${day.early_minutes} min` : '—'],
          ['Missing punches', day.missing_punches || '—'],
          ['Overtime', day.overtime_minutes ? fmt.hours(day.overtime_minutes) : '—'],
          ['Leave', day.leave ? `${day.leave.name}${day.leave.part !== 'full' ? ` (${day.leave.part})` : ''}` : '—'],
          ['Holiday', day.holiday ?? '—'],
        ]}
      />
      <div>
        <div className="mb-3 text-[13px] font-semibold text-ink-2">Timeline</div>
        <PunchList punches={day.punches} />
      </div>
    </div>
  );
}
