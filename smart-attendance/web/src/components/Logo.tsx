import { useId } from 'react';

export function LogoMark({ size = 36 }: { size?: number }) {
  // Unique per logo: a shared id breaks the fill when the first logo on the page is hidden (e.g. the sidebar in print).
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4F86FF" />
          <stop offset="1" stopColor="#1F57EB" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id})`} />
      <path d="M28.5 14.2A10 10 0 1 0 28.5 25.8" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" />
      <path d="m16.4 20.2 3.1 3 5.6-6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div className="min-w-0 leading-none">
        <div className="text-[22px] font-bold tracking-[-0.02em] text-ink">KHCOLO</div>
        {subtitle && <div className="mt-1 max-w-[180px] truncate text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">{subtitle}</div>}
      </div>
    </div>
  );
}
