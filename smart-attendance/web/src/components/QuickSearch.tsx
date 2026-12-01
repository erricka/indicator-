import { useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Search, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import type { Employee } from '@/lib/types';
import { useNav } from './Layout';
import { Avatar, cx } from './ui';
import { tr } from '@/lib/i18n';

type Result = { key: string; label: string; hint: string; to: string; person?: Employee };

export function QuickSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const nav = useNav();
  const navigate = useNavigate();
  const { can } = useAuth();
  const q = useDebounced(term.trim(), 200);
  const people = useQuery({
    queryKey: ['quick-people', q],
    enabled: open && q.length > 1 && can('staff.create', 'staff.manage', 'checkin.control', 'reports.department'),
    queryFn: () => api<{ data: Employee[] }>('/employees', { query: { search: q, per_page: 6 } }).then((r) => r.data),
  });

  const pages = useMemo(
    () => nav.flatMap((g) => (g.to ? [{ label: g.label, to: g.to, hint: tr('Page') }] : g.children!.map((c) => ({ label: c.label, to: c.to, hint: g.label })))),
    [nav],
  );
  const results: Result[] = [
    ...pages.filter((p) => p.label.toLowerCase().includes(term.toLowerCase())).map((p) => ({ key: p.to, label: p.label, hint: p.hint, to: p.to })),
    ...(people.data ?? []).map((p) => ({ key: `p${p.id}`, label: p.name, hint: `${p.employee_code} · ${p.position ?? p.role}`, to: `/company/employees?open=${p.id}`, person: p })),
  ];

  useEffect(() => {
    if (open) {
      setTerm('');
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [term]);

  if (!open) return null;
  const go = (r?: Result) => {
    if (!r) return;
    onClose();
    navigate(r.to);
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="animate-pop w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-5 text-muted" />
          <input
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, results.length - 1)));
              if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
              if (e.key === 'Enter') go(results[active]);
            }}
            placeholder={tr('Search pages and people…')}
            className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          />
          <kbd className="rounded-md border border-line-strong px-1.5 py-0.5 text-[11px] text-muted">ESC</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2 scrollbar-thin">
          {results.length === 0 && <div className="px-3 py-8 text-center text-sm text-muted">No matches for “{term}”.</div>}
          {results.map((r, i) => (
            <button
              key={r.key}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(r)}
              className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left', i === active && 'bg-subtle')}
            >
              {r.person ? <Avatar name={r.person.name} size={30} /> : <span className="grid size-[30px] place-items-center rounded-lg border border-line text-muted"><UserRound className="hidden" /><Search className="size-4" /></span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{r.label}</span>
                <span className="block truncate text-xs text-muted">{r.hint}</span>
              </span>
              {i === active && <CornerDownLeft className="size-4 text-muted" />}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
