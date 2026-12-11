import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, Bell, Building2, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, Clock3, FileBarChart2, KeyRound, LayoutDashboard,
  LogOut, Megaphone, Menu, MessageSquareText, Moon, Search, Settings, Sun, UserRound, X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt } from '@/lib/format';
import { usePendingCounts, useTheme } from '@/lib/hooks';
import type { Notice, Permission } from '@/lib/types';
import { ChangePasswordModal } from './ChangePassword';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';
import { QuickSearch } from './QuickSearch';
import { Avatar, Badge, Button, Modal, cx } from './ui';
import { locale, tr } from '@/lib/i18n';
import { alertPermission, allowAlerts, listenForPush, registerForPush, type AlertPermission } from '@/lib/push';

type Item = { to: string; label: string; perms?: Permission[]; badge?: number };
type Group = { key: string; label: string; icon: ReactNode; to?: string; perms?: Permission[]; children?: Item[] };

export function useNav(): Group[] {
  const { can } = useAuth();
  const pending = usePendingCounts(can('requests.approve'));
  const p = pending.data;
  const groups: Group[] = [
    { key: 'dashboard', label: tr('Dashboard'), icon: <Activity className="size-[18px]" />, to: '/', perms: ['reports.department', 'reports.all', 'checkin.control', 'staff.create'] },
    { key: 'me', label: tr('My Attendance'), icon: <LayoutDashboard className="size-[18px]" />, to: '/me' },
    { key: 'calendar', label: tr('Calendar'), icon: <CalendarDays className="size-[18px]" />, to: '/calendar' },
    {
      key: 'company', label: tr('Company'), icon: <Building2 className="size-[18px]" />, perms: ['staff.create', 'staff.manage', 'settings.manage', 'checkin.control'],
      children: [
        { to: '/company/employees', label: tr('Employees'), perms: ['staff.create', 'staff.manage', 'checkin.control'] },
        { to: '/company/structure', label: tr('Structure'), perms: ['settings.manage'] },
        { to: '/company/sites', label: tr('Work Sites'), perms: ['settings.manage'] },
        { to: '/company/schedules', label: tr('Working Hours'), perms: ['settings.manage'] },
        { to: '/company/roster', label: tr('Roster'), perms: ['checkin.control'] },
        { to: '/company/holidays', label: tr('Public Holidays'), perms: ['settings.manage'] },
        { to: '/company/audit-log', label: tr('Audit Log'), perms: ['settings.manage'] },
      ],
    },
    {
      key: 'activities', label: tr('Activities'), icon: <Clock3 className="size-[18px]" />, perms: ['reports.department', 'reports.all', 'requests.approve', 'checkin.control'],
      children: [
        { to: '/activities/attendance', label: tr('Attendance'), perms: ['reports.department', 'reports.all'] },
        { to: '/activities/leave', label: tr('Leave'), perms: ['requests.approve', 'leave.manage'], badge: p?.leave },
        { to: '/activities/missed', label: tr('Missed Punch'), perms: ['requests.approve'], badge: p?.corrections },
        { to: '/activities/overtime', label: tr('Overtime'), perms: ['requests.approve'], badge: p?.overtime },
        { to: '/activities/check-ins', label: tr('Check-in Control'), perms: ['checkin.control', 'corrections.edit'] },
      ],
    },
    { key: 'reports', label: tr('Reports'), icon: <FileBarChart2 className="size-[18px]" />, to: '/reports' },
    { key: 'announcements', label: tr('Announcements'), icon: <Megaphone className="size-[18px]" />, to: '/announcements', perms: ['settings.manage'] },
  ];
  return groups
    .map((g) => ({ ...g, children: g.children?.filter((c) => !c.perms || can(...c.perms)) }))
    .filter((g) => (!g.perms || can(...g.perms)) && (!g.children || g.children.length > 0))
    .filter((g) => !(g.key === 'me' && can('reports.all')));
}

function NavGroup({ group, onNavigate }: { group: Group; onNavigate: () => void }) {
  const location = useLocation();
  const inside = group.children?.some((c) => location.pathname.startsWith(c.to)) ?? false;
  const [open, setOpen] = useState(inside || group.key === 'activities' || group.key === 'company');
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const row = 'flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium transition';

  if (group.to) {
    return (
      <NavLink to={group.to} end onClick={onNavigate} className={({ isActive }) => cx(row, isActive ? 'bg-subtle text-ink ring-1 ring-line' : 'text-ink-2 hover:bg-subtle')}>
        <span className="text-ink-2">{group.icon}</span>
        {group.label}
      </NavLink>
    );
  }
  const total = group.children?.reduce((a, c) => a + (c.badge ?? 0), 0) ?? 0;
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className={cx(row, inside ? 'bg-subtle text-ink ring-1 ring-line' : 'text-ink-2 hover:bg-subtle')}>
        <span className="text-ink-2">{group.icon}</span>
        <span className="flex-1 text-left">{group.label}</span>
        {!open && total > 0 && <Badge>{fmt.two(total)}</Badge>}
        {open ? <ChevronDown className="size-4 text-muted" /> : <ChevronRight className="size-4 text-muted" />}
      </button>
      {open && (
        <div className="relative mt-1 ml-[22px] border-l border-line pl-3">
          {group.children!.map((c) => (
            <NavLink
              key={c.to}
              to={c.to}
              onClick={onNavigate}
              className={({ isActive }) => cx('group flex h-9 items-center gap-3 rounded-lg pr-2 pl-2 text-[15px] transition', isActive ? 'font-semibold text-ink' : 'text-ink-2 hover:text-ink')}
            >
              {({ isActive }) => (
                <>
                  <span className={cx('grid size-[18px] place-items-center rounded-[5px] border', isActive ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/15' : 'border-line-strong')}>
                    <span className={cx('size-1 rounded-full', isActive ? 'bg-brand-500' : 'bg-muted/60')} />
                  </span>
                  <span className="flex-1">{c.label}</span>
                  {!!c.badge && <Badge>{fmt.two(c.badge)}</Badge>}
                </>
              )}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

function ThemeSwitch() {
  const { dark, set } = useTheme();
  const btn = 'flex h-9 flex-1 items-center justify-center gap-2 rounded-[9px] text-sm font-medium transition';
  return (
    <div className="flex rounded-xl border border-line bg-subtle p-1 shadow-card">
      <button onClick={() => set('light')} className={cx(btn, !dark ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted')}>
        <Sun className="size-4" /> {tr('Light')}
      </button>
      <button onClick={() => set('dark')} className={cx(btn, dark ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted')}>
        <Moon className="size-4" /> {tr('Dark')}
      </button>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const nav = useNav();
  const { can, me } = useAuth();
  return (
    <div className="flex h-full flex-col px-5 pt-6 pb-5">
      <div className="px-1 pb-6">
        <Logo subtitle={me?.type === 'tenant' ? me.tenant.name : undefined} />
      </div>
      <div className="mb-5 h-px bg-line" />
      <nav className="-mx-1 flex-1 space-y-1 overflow-y-auto px-1 scrollbar-thin">
        {nav.map((g) => (
          <NavGroup key={g.key} group={g} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className="mt-4 space-y-1">
        {can('settings.manage', 'leave.manage') && (
          <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => cx('flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium', isActive ? 'bg-subtle text-ink ring-1 ring-line' : 'text-ink-2 hover:bg-subtle')}>
            <Settings className="size-[18px]" /> {tr('Settings')}
          </NavLink>
        )}
        <NavLink to="/account" onClick={onNavigate} className={({ isActive }) => cx('flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium', isActive ? 'bg-subtle text-ink ring-1 ring-line' : 'text-ink-2 hover:bg-subtle')}>
          <UserRound className="size-[18px]" /> {tr('My Account')}
        </NavLink>
      </div>
      <div className="mt-5">
        <ThemeSwitch />
      </div>
    </div>
  );
}

function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api<{ data: Notice[]; unread: number }>('/notifications') });
  const navigate = useNavigate();
  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' });
    q.refetch();
  };
  const [detail, setDetail] = useState<Notice | null>(null);
  // Clicking a notification shows it in full; it is marked read.
  const show = (n: Notice) => {
    setOpen(false);
    setDetail(n);
    if (!n.read) api(`/notifications/${n.id}/read`, { method: 'POST' }).then(() => q.refetch());
  };
  const targetOf = (n: Notice) => {
    // Substitute requests and answers belong to the person's own page.
    const map: Record<string, string> = { 'leave.cover': '/me', leave: '/activities/leave', corrections: '/activities/missed', correction: '/activities/missed', overtime: '/activities/overtime', holidays: '/company/holidays', password: '/company/employees' };
    return Object.entries(map).find(([k]) => n.kind.startsWith(k))?.[1];
  };
  // Notifications on the screen while the site is closed: allowed once, then connected each visit.
  const [perm, setPerm] = useState<AlertPermission | null>(null);
  useEffect(() => {
    void alertPermission().catch((): AlertPermission => 'unsupported').then((now) => {
      setPerm(now);
      if (now === 'granted') registerForPush().catch(() => undefined);
    });
  }, []);
  // A notification clicked on the screen opens here in full.
  const qc = useQueryClient();
  useEffect(() => listenForPush((id) => {
    api<{ data: Notice }>(`/notifications/${id}`).then((r) => (setDetail(r.data), qc.invalidateQueries({ queryKey: ['notifications'] }))).catch(() => undefined);
  }), [qc]);
  const turnOn = async () => setPerm(await allowAlerts());
  const unread = q.data?.unread ?? 0;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={tr('Notifications')} className="relative grid size-10 place-items-center rounded-[10px] border border-line-strong bg-surface text-ink-2 shadow-card hover:bg-subtle">
        <Bell className="size-[18px]" />
        {unread > 0 && <span className="absolute -top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-surface">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-pop absolute right-0 z-40 mt-2 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="font-semibold text-ink">{tr('Notifications')}</div>
              {unread > 0 && <button onClick={readAll} className="text-[13px] font-semibold text-brand-500">{tr('Mark all read')}</button>}
            </div>
            {(perm === 'ask' || perm === 'blocked' || perm === 'install') && (
              <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <Bell className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{tr('Turn on notifications')}</div>
                  <div className="mt-0.5">{perm === 'install'
                    ? tr('On iPhone, tap Share, then Add to Home Screen, and open KHCOLO Atten from your Home Screen to get notifications.')
                    : perm === 'blocked'
                      ? tr('Notifications are blocked for this site. Click the lock icon next to the address, open Notifications and choose Allow.')
                      : tr('See approvals, requests and announcements on your screen, even when this site is closed.')}</div>
                  {perm === 'ask' && <Button size="sm" variant="primary" className="mt-2" onClick={() => void turnOn()}>{tr('Allow notifications')}</Button>}
                </div>
              </div>
            )}
            <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
              {(q.data?.data ?? []).length === 0 && <div className="px-4 py-10 text-center text-sm text-muted">{tr("You're all caught up.")}</div>}
              {q.data?.data.slice(0, 30).map((n) => (
                <button key={n.id} onClick={() => show(n)} className="flex w-full gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-subtle">
                  <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-brand-500')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">{tr(n.data.title)}</span>
                    <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted">{tr(n.data.body)}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{fmt.ago(n.created_at)}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {detail && (
        <Modal open onClose={() => setDetail(null)} title={tr(detail.data.title)} width={480}
          description={new Date(detail.created_at).toLocaleString(locale(), { dateStyle: 'full', timeStyle: 'short' })}
          footer={<>
            {targetOf(detail) && <Button onClick={() => { navigate(targetOf(detail)!); setDetail(null); }}>{tr('Open')}</Button>}
            <Button variant="primary" onClick={() => setDetail(null)}>{tr('Done')}</Button>
          </>}>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{tr(detail.data.body)}</p>
          {typeof detail.data.from === 'string' && <p className="mt-4 border-t border-line pt-3 text-sm text-muted">{tr('From {name}', { name: detail.data.from })}</p>}
        </Modal>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const navigate = useNavigate();
  if (me?.type !== 'tenant') return null;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-3 rounded-xl py-1 pr-1 pl-1 hover:bg-subtle sm:pr-2">
        <Avatar name={me.user.name} size={38} src={me.user.avatar_url} />
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[15px] font-medium text-ink">{me.user.name}</span>
          <span className="block text-xs text-muted capitalize">{me.user.role}</span>
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-pop absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 shadow-pop">
            <div className="px-3 py-2.5">
              <div className="text-sm font-semibold text-ink">{me.user.name}</div>
              <div className="text-xs text-muted">
                {me.user.employee_code} · {me.tenant.name}
              </div>
            </div>
            <div className="my-1 h-px bg-line" />
            <button onClick={() => (setOpen(false), navigate('/account'))} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-ink-2 hover:bg-subtle">
              <UserRound className="size-4" /> {tr('My account')}
            </button>
            <button onClick={() => (setOpen(false), setPw(true))} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-ink-2 hover:bg-subtle">
              <KeyRound className="size-4" /> {tr('Change password')}
            </button>
            <button onClick={() => logout().then(() => navigate('/login'))} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10">
              <LogOut className="size-4" /> {tr('Sign out')}
            </button>
          </div>
        </>
      )}
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

export function AppLayout() {
  const [mobileNav, setMobileNav] = useState(false);
  const [search, setSearch] = useState(false);
  const { me } = useAuth();
  const navigate = useNavigate();
  const isMac = useMemo(() => /Mac|iPhone|iPad/.test(navigator.platform), []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 's')) {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const mustChange = me?.type === 'tenant' && me.user.must_change_password;

  return (
    <div className="flex h-full bg-canvas print:block print:h-auto print:bg-white">
      <aside className="hidden w-[272px] shrink-0 border-r border-line bg-surface lg:block print:hidden">
        <Sidebar onNavigate={() => undefined} />
      </aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMobileNav(false)}>
          <aside className="animate-slide h-full w-[284px] bg-surface shadow-pop" onClick={(e) => e.stopPropagation()}>
            <button className="absolute top-5 left-[244px] rounded-lg p-1 text-muted" onClick={() => setMobileNav(false)} aria-label={tr('Close menu')}>
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMobileNav(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="sticky top-0 z-20 flex h-[76px] print:hidden shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
          <button className="grid size-10 place-items-center rounded-[10px] border border-line-strong lg:hidden" onClick={() => setMobileNav(true)} aria-label={tr('Open menu')}>
            <Menu className="size-5" />
          </button>
          <button
            onClick={() => setSearch(true)}
            className="flex h-11 w-full max-w-[500px] min-w-0 items-center gap-3 rounded-xl border border-line-strong bg-surface px-3.5 text-left text-[15px] text-muted shadow-card hover:border-muted/40"
          >
            <Search className="size-[18px] shrink-0" />
            <span className="flex-1 truncate">{tr('Search anything ...')}</span>
            <span className="hidden items-center gap-1.5 text-sm text-ink-2 md:flex">
              <kbd className="grid h-6 min-w-6 place-items-center rounded-md border border-line-strong px-1 text-xs">{isMac ? '⌘' : tr('Ctrl')}</kbd>+
              <kbd className="grid size-6 place-items-center rounded-md border border-line-strong text-xs">K</kbd>
              <span className="ml-1">{tr('Quick search')}</span>
            </span>
          </button>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <LanguageSwitch signedIn className="hidden md:flex" />
            <button onClick={() => navigate('/announcements')} className="hidden size-10 place-items-center rounded-[10px] border border-line-strong bg-surface text-ink-2 shadow-card hover:bg-subtle sm:grid" aria-label={tr('Announcements')}>
              <MessageSquareText className="size-[18px]" />
            </button>
            <NotificationsMenu />
            <UserMenu />
          </div>
        </header>
        {mustChange && (
          <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <ClipboardCheck className="size-4" /> {tr("You're using a temporary password. Choose your own in")} <button className="font-semibold underline" onClick={() => navigate('/account')}>{tr('My Account')}</button>.
          </div>
        )}
        <main className="min-w-0 flex-1 overflow-y-auto scrollbar-thin print:overflow-visible">
          <Outlet />
        </main>
      </div>
      <QuickSearch open={search} onClose={() => setSearch(false)} />
    </div>
  );
}
