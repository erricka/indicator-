import { Building2, LogOut, Moon, Sun } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { Logo } from '@/components/Logo';
import { Avatar, cx } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/hooks';

export function PlatformLayout() {
  const { me, logout } = useAuth();
  const { dark, set } = useTheme();
  const navigate = useNavigate();
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex h-[72px] items-center gap-6 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-8">
        <Logo subtitle="Platform" />
        <nav className="hidden items-center gap-1 sm:flex">
          <NavLink to="/platform" end className={({ isActive }) => cx('flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold', isActive ? 'bg-subtle text-ink' : 'text-muted hover:text-ink')}>
            <Building2 className="size-4" /> Companies
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => set(dark ? 'light' : 'dark')} className="grid size-10 place-items-center rounded-[10px] border border-line-strong text-ink-2 hover:bg-subtle" aria-label="Toggle theme">{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
          <div className="hidden items-center gap-2.5 sm:flex">
            <Avatar name={me?.user.name ?? 'Owner'} size={36} />
            <div className="leading-tight"><div className="text-sm font-semibold text-ink">{me?.user.name}</div><div className="text-xs text-muted">Super admin</div></div>
          </div>
          <button onClick={() => logout().then(() => navigate('/login'))} className="grid size-10 place-items-center rounded-[10px] border border-line-strong text-ink-2 hover:bg-subtle" aria-label="Sign out"><LogOut className="size-4" /></button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto scrollbar-thin"><Outlet /></main>
    </div>
  );
}
