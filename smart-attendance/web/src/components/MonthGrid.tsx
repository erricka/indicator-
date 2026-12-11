import type { ReactNode } from 'react';
import { addDays, iso, parse } from '@/lib/format';
import { cx } from './ui';
import { tr } from '@/lib/i18n';

/** A Monday-first month calendar; `render` fills each day. */
export function MonthGrid({ month, render, isRest }: { month: string; render: (date: string) => ReactNode; isRest?: (date: string) => boolean }) {
  const first = parse(`${month}-01`);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = cells[35].getMonth() === first.getMonth() ? 6 : 5;
  const today = iso(new Date());
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="grid grid-cols-7 border-b border-line bg-subtle text-[13px] font-medium text-ink-2">
        {[tr('Mon'), tr('Tue'), tr('Wed'), tr('Thu'), tr('Fri'), tr('Sat'), tr('Sun')].map((d) => <div key={d} className="px-3 py-2.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.slice(0, weeks * 7).map((d, i) => {
          const k = iso(d);
          const out = d.getMonth() !== first.getMonth();
          return (
            <div key={k} className={cx('min-h-[104px] border-line p-2', i % 7 !== 6 && 'border-r', i < (weeks - 1) * 7 && 'border-b', !out && isRest?.(k) && 'hatch', out && 'bg-subtle/40')}>
              <div className={cx('mb-1.5 inline-grid size-7 place-items-center rounded-full text-[13px] font-semibold', k === today ? 'bg-brand-500 text-white' : out ? 'text-muted/50' : 'text-ink-2')}>{d.getDate()}</div>
              {!out && render(k)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
