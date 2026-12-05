import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { addDays, fmt, iso, parse } from '@/lib/format';
import { cx } from './ui';
import { tr, formatDate } from '@/lib/i18n';

/** Date button like the design (“08, August 2025”) with a small month calendar. */
export function DatePicker({ value, onChange, label }: { value: string; onChange: (v: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => parse(value));
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = iso(new Date());
  return (
    <div className="relative">
      <button onClick={() => (setCursor(parse(value)), setOpen((o) => !o))} className="flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 text-sm font-medium text-ink-2 shadow-card hover:bg-subtle">
        <CalendarDays className="size-4" />
        {label ?? fmt.dateLabel(value)}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-pop absolute right-0 z-40 mt-2 w-[296px] rounded-2xl border border-line bg-surface p-3 shadow-pop">
            <div className="mb-2 flex items-center justify-between">
              <button className="rounded-lg p-1.5 hover:bg-subtle" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label={tr('Previous month')}>
                <ChevronLeft className="size-4" />
              </button>
              <div className="text-sm font-semibold text-ink">{formatDate(cursor, { month: 'long', year: 'numeric' })}</div>
              <button className="rounded-lg p-1.5 hover:bg-subtle" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label={tr('Next month')}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <div key={d} className="py-1">{d}</div>)}
              {days.map((d) => {
                const k = iso(d);
                return (
                  <button
                    key={k}
                    onClick={() => (onChange(k), setOpen(false))}
                    className={cx(
                      'h-9 rounded-lg text-sm font-medium transition',
                      d.getMonth() !== cursor.getMonth() ? 'text-muted/50' : 'text-ink-2',
                      k === value ? 'bg-brand-500 text-white' : 'hover:bg-subtle',
                      k === today && k !== value && 'ring-1 ring-brand-500',
                    )}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            <button onClick={() => (onChange(today), setOpen(false))} className="mt-2 h-8 w-full rounded-lg text-sm font-semibold text-brand-500 hover:bg-brand-50 dark:hover:bg-brand-500/10">{tr('Today')}</button>
          </div>
        </>
      )}
    </div>
  );
}
