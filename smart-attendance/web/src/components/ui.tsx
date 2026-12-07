import clsx from 'clsx';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import {
  createContext, useCallback, useContext, useEffect, useId, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '@/lib/i18n';

export const cx = clsx;

/* ---------------------------------------------------------------- buttons */
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', loading, icon, iconRight, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-semibold transition active:translate-y-px disabled:pointer-events-none disabled:opacity-55',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20',
        size === 'sm' && 'h-8 px-3 text-[13px]',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-5 text-[15px]',
        variant === 'primary' && 'border border-brand-600 bg-brand-500 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(31_87_235/0.35)] hover:bg-brand-600',
        variant === 'secondary' && 'border border-line-strong bg-surface text-ink-2 shadow-card hover:bg-subtle',
        variant === 'ghost' && 'text-ink-2 hover:bg-subtle',
        variant === 'danger' && 'border border-red-600 bg-red-500 text-white hover:bg-red-600',
        variant === 'success' && 'border border-emerald-600 bg-emerald-500 text-white hover:bg-emerald-600',
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
      {iconRight}
    </button>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={cx('relative grid size-10 place-items-center rounded-[10px] border border-line-strong bg-surface text-ink-2 shadow-card transition hover:bg-subtle', className)}
    >
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------- inputs */
export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1.5', className)}>
      {label && <span className="text-[13px] font-semibold text-ink-2">{label}</span>}
      {children}
      {error ? <span className="text-xs font-medium text-red-600">{error}</span> : hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

const control =
  'w-full rounded-[10px] border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-muted/80 shadow-card outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-subtle';

export function Input({ className, icon, ...rest }: InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode; ref?: Ref<HTMLInputElement> }) {
  if (!icon) return <input {...rest} className={cx(control, 'h-10', className)} />;
  return (
    <div className={cx('relative', className)}>
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">{icon}</span>
      <input {...rest} className={cx(control, 'h-10 pl-9')} />
    </div>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(control, 'min-h-[88px] py-2.5', className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx('relative', className)}>
      <select {...rest} className={cx(control, 'h-10 appearance-none pr-9')}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" />
    </div>
  );
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      {(label || description) && (
        <label htmlFor={id} className="cursor-pointer">
          {label && <div className="text-sm font-semibold text-ink">{label}</div>}
          {description && <div className="mt-0.5 text-[13px] text-muted">{description}</div>}
        </label>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-brand-500' : 'bg-line-strong')}
      >
        <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition', checked && 'translate-x-5')} />
      </button>
    </div>
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center gap-2.5 text-sm text-ink-2">
      <span className={cx('grid size-[18px] place-items-center rounded-[5px] border transition', checked ? 'border-brand-500 bg-brand-500 text-white' : 'border-line-strong bg-surface')}>
        {checked && <Check className="size-3.5" strokeWidth={3} />}
      </span>
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ cards */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl border border-line bg-surface shadow-card', className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 px-4 pt-6 pb-5 sm:px-6">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </Card>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-12 place-items-center rounded-2xl border border-line bg-subtle text-muted">{icon}</div>}
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {body && <div className="mt-1 max-w-sm text-sm text-muted">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-muted', className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-lg bg-subtle', className)} />;
}

/* -------------------------------------------------------- avatar & chips */
const AVATAR = ['#F97316', '#0EA5E9', '#8B5CF6', '#10B981', '#EC4899', '#F59E0B', '#6366F1', '#14B8A6', '#EF4444', '#84CC16'];

export function Avatar({ name, size = 36, src }: { name: string; size?: number; src?: string | null }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  const color = AVATAR[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-bold text-white ring-2 ring-surface"
      style={{ width: size, height: size, fontSize: size * 0.36, background: `linear-gradient(135deg, ${color}, ${color}cc)` }}
    >
      {initials}
    </span>
  );
}

export type Tone = 'green' | 'amber' | 'purple' | 'red' | 'teal' | 'blue' | 'gray' | 'pink';
const TONES: Record<Tone, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300',
  amber: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
  purple: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300',
  red: 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300',
  teal: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300',
  blue: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300',
  gray: 'border-line-strong bg-subtle text-ink-2',
  pink: 'border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-500/30 dark:bg-pink-500/10 dark:text-pink-300',
};

export function Chip({ tone = 'gray', icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[13px] font-medium whitespace-nowrap', TONES[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export function Badge({ children, tone = 'amber' }: { children: ReactNode; tone?: Tone }) {
  return <span className={cx('inline-flex h-5 min-w-6 items-center justify-center rounded-md border px-1.5 text-[11px] font-bold', TONES[tone])}>{children}</span>;
}

export const STATUS_TONE: Record<string, Tone> = { pending: 'amber', approved: 'green', rejected: 'red', cancelled: 'gray' };

/* ------------------------------------------------------------------- tabs */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-subtle p-1 scrollbar-thin">
      {items.map((i) => (
        <button
          key={i.value}
          onClick={() => onChange(i.value)}
          className={cx(
            'flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap transition',
            value === i.value ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted hover:text-ink',
          )}
        >
          {i.label}
          {i.count !== undefined && i.count > 0 && <Badge tone={value === i.value ? 'blue' : 'gray'}>{i.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------- modal & drawer */
function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Modal({ open, onClose, title, description, children, footer, width = 520 }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  useEscape(onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-pop sm:rounded-2xl"
        style={{ maxWidth: width }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="-m-1 rounded-lg p-1 text-muted hover:bg-subtle hover:text-ink" aria-label={tr('Close')}>
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-5 scrollbar-thin">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-subtle/60 px-5 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, description, children, footer, width = 480 }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  useEscape(onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]" onMouseDown={onClose}>
      <aside onMouseDown={(e) => e.stopPropagation()} className="animate-slide flex h-full w-full flex-col border-l border-line bg-surface shadow-pop" style={{ maxWidth: width }}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="-m-1 rounded-lg p-1 text-muted hover:bg-subtle hover:text-ink" aria-label={tr('Close')}>
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ toast */
type Toast = { id: number; tone: 'success' | 'error' | 'info'; text: ReactNode };
const ToastCtx = createContext<(tone: Toast['tone'], text: ReactNode) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast['tone'], text: ReactNode) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-[60] flex flex-col items-center gap-2 sm:left-auto sm:items-end">
          {items.map((t) => (
            <div
              key={t.id}
              role="status"
              className={cx(
                'animate-pop pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-pop',
                t.tone === 'success' && 'border-emerald-200 bg-white text-emerald-800 dark:border-emerald-500/30 dark:bg-[#132a22] dark:text-emerald-200',
                t.tone === 'error' && 'border-red-200 bg-white text-red-700 dark:border-red-500/30 dark:bg-[#2c1717] dark:text-red-200',
                t.tone === 'info' && 'border-line bg-surface text-ink',
              )}
            >
              <span className={cx('size-2 rounded-full', t.tone === 'success' ? 'bg-emerald-500' : t.tone === 'error' ? 'bg-red-500' : 'bg-brand-500')} />
              {t.text}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/* --------------------------------------------------------------- stat card */
export function StatCard({ icon, label, value, caption, tone, onClick, active }: {
  icon: ReactNode; label: string; value: ReactNode; caption?: ReactNode; tone?: string; onClick?: () => void; active?: boolean;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={cx(
        'group flex min-w-0 flex-col rounded-2xl border bg-surface p-4 text-left shadow-card transition sm:p-5',
        active ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-line',
        onClick && 'hover:border-line-strong hover:shadow-pop',
      )}
    >
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-[10px] border border-line-strong bg-surface text-ink-2 shadow-card" style={tone ? { color: tone } : undefined}>
          {icon}
        </span>
        <span className="truncate text-[15px] font-semibold text-ink sm:text-[17px]">{label}</span>
      </div>
      <div className="mt-5 text-[26px] leading-none font-semibold tracking-tight text-ink tabular-nums">{value}</div>
      {caption && <div className="mt-2 truncate text-[14px] text-muted">{caption}</div>}
    </Tag>
  );
}

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(120px,auto)_1fr] gap-x-6 gap-y-3 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="font-medium text-ink">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
