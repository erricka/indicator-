import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, auth, signIn, signOut, verifyPhoneCode } from './api';
import type { Me, Permission, PlatformPermission } from './types';
import { tr } from '@/lib/i18n';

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [hasSession, setHasSession] = useState(() => auth.get() !== null);
  const qc = useQueryClient();
  useEffect(() => auth.subscribe((s) => setHasSession(s !== null)), []);

  const meQuery = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled: hasSession, staleTime: 60_000, retry: false });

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
        qc.clear();
        await signIn(company, username, password);
        await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
      },
      finishWithCode: async (company, challenge, code) => {
        qc.clear();
        await verifyPhoneCode(company, challenge, code);
        await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
      },
      logout: async () => {
        await signOut();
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
