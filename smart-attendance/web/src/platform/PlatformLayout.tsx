import { Activity, Building2, LogOut, Moon, Sun, UsersRound } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { Avatar, cx } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/hooks';
import { tr } from '@/lib/i18n';
import { PORTAL_PATH } from '@/pages/Login';

export function PlatformLayout() {
  const { me, logout, platformCan } = useAuth();
  const role = me?.type === 'super_admin' && me.user.platform_role === 'sub_admin' ? tr('Sub-admin') : tr('Owner');
  const { dark, set } = useTheme();
  const navigate = useNavigate();
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex h-[72px] items-center gap-6 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-8">
        <Logo subtitle={tr('Platform')} />
        <nav className="hidden items-center gap-1 sm:flex">
          <NavLink to="/platform" end className={({ isActive }) => cx('flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold', isActive ? 'bg-subtle text-ink' : 'text-muted hover:text-ink')}>
            <Building2 className="size-4" /> {tr('Companies')}
          </NavLink>
          {platformCan('users.manage') && (
            <NavLink to="/platform/users" className={({ isActive }) => cx('flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold', isActive ? 'bg-subtle text-ink' : 'text-muted hover:text-ink')}>
              <UsersRound className="size-4" /> {tr('Users')}
            </NavLink>
          )}
          {platformCan('monitoring.view') && (
            <NavLink to="/platform/monitoring" className={({ isActive }) => cx('flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold', isActive ? 'bg-subtle text-ink' : 'text-muted hover:text-ink')}>
              <Activity className="size-4" /> {tr('Monitoring')}
            </NavLink>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitch className="hidden sm:flex" />
          <button onClick={() => set(dark ? 'light' : 'dark')} className="grid size-10 place-items-center rounded-[10px] border border-line-strong text-ink-2 hover:bg-subtle" aria-label={tr('Toggle theme')}>{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
          <div className="hidden items-center gap-2.5 sm:flex">
            <Avatar name={me?.user.name ?? tr('Owner')} size={36} />
            <div className="leading-tight"><div className="text-sm font-semibold text-ink">{me?.user.name}</div><div className="text-xs text-muted">{role}</div></div>
          </div>
          <button onClick={() => logout().then(() => navigate(PORTAL_PATH))} className="grid size-10 place-items-center rounded-[10px] border border-line-strong text-ink-2 hover:bg-subtle" aria-label={tr('Sign out')}><LogOut className="size-4" /></button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto scrollbar-thin"><Outlet /></main>
    </div>
  );
}
