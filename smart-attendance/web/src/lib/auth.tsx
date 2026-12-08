import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, auth, signIn, signOut, verifyPhoneCode } from './api';
import type { Me, Permission, PlatformPermission } from './types';
import { tr } from '@/lib/i18n';
import { useToast } from '@/components/ui';
import { LIVE_REFRESH_MS } from './live';
import { unregisterPush } from './push';

type AuthState = {
  me: Me | undefined;
  loading: boolean;
  signedIn: boolean;
  can: (...perms: Permission[]) => boolean;
  /** Owner portal: whether the signed-in portal user has any of these permissions. */
  platformCan: (...perms: PlatformPermission[]) => boolean;
  login: (company: string | null, username: string, password: string) => Promise<void>;
  /** The last sign-in step: the code texted to the profile's phone number. */
  finishWithCode: (company: string | null, challenge: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refetch: () => void;
};

const Ctx = createContext<AuthState | null>(null);

const ROLE_NAMES: Record<string, string> = { admin: 'Admin', supervisor: 'Supervisor', staff: 'Staff' };

/** Who is signed in and what they may do: when this changes, the screens reload. */
function accessKey(me: Me): string {
  return me.type === 'tenant'
    ? `${me.user.id}:${me.user.role}:${[...me.user.permissions].sort().join(',')}`
    : `${me.user.id}:${me.user.platform_role}:${[...(me.user.permissions ?? [])].sort().join(',')}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [hasSession, setHasSession] = useState(() => auth.get() !== null);
  const qc = useQueryClient();
  useEffect(() => auth.subscribe((s) => setHasSession(s !== null)), []);

  // Polled like other live data: a role changed by HR or the owner portal (admin to
  // supervisor, say) reaches the open screens within seconds, without signing in again.
  const meQuery = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled: hasSession, staleTime: 5_000, retry: false, refetchInterval: LIVE_REFRESH_MS });
  const toast = useToast();
  const access = meQuery.data ? accessKey(meQuery.data) : null;
  const lastAccess = useRef<string | null>(null);
  useEffect(() => {
    if (access === null) return;
    const before = lastAccess.current;
    lastAccess.current = access;
    if (before === null || before === access) return;
    // New rights: every list and page loads again for the new role (a supervisor sees only their units).
    qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    const me = meQuery.data;
    if (me?.type === 'tenant') toast('success', tr('Your role is now {role}. The screens have been updated.', { role: tr(ROLE_NAMES[me.user.role] ?? me.user.role) }));
    else toast('success', tr('Your access has changed. The screens have been updated.'));
  }, [access, meQuery.data, qc, toast]);

  const value = useMemo<AuthState>(() => {
    const me = hasSession ? meQuery.data : undefined;
    const perms = me?.type === 'tenant' ? me.user.permissions : [];
    const platformPerms = me?.type === 'super_admin' ? (me.user.permissions ?? []) : [];
    return {
      me,
      loading: hasSession && meQuery.isLoading,
      signedIn: hasSession,
      can: (...p) => p.some((x) => perms.includes(x)),
      platformCan: (...p) => p.some((x) => platformPerms.includes(x)),
      login: async (company, username, password) => {
        lastAccess.current = null;
        qc.clear();
        await signIn(company, username, password);
        await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
      },
      finishWithCode: async (company, challenge, code) => {
        lastAccess.current = null;
        qc.clear();
        await verifyPhoneCode(company, challenge, code);
        await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
      },
      logout: async () => {
        // This browser stops getting the signed-out person's notifications.
        await unregisterPush();
        await signOut();
        lastAccess.current = null;
        qc.clear();
      },
      refetch: () => void meQuery.refetch(),
    };
  }, [hasSession, meQuery, qc]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

/** The signed-in company user (only inside the tenant area). */
export function useTenantUser() {
  const { me } = useAuth();
  if (me?.type !== 'tenant') throw new Error(tr('Not a company user'));
  return me;
}
