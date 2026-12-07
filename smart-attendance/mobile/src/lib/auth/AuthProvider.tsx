import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { config } from '@/config';
import { api, sessionStore, signIn as apiSignIn, signInWithInvite as apiSignInWithInvite, signOut as apiSignOut, verifyPhone as apiVerifyPhone } from '@/lib/api/client';
import type { Me, Tenant } from '@/lib/api/types';
import { setDisplayTimezone } from '@/lib/format';
import { hasChosenLang, setLang } from '@/lib/i18n';
import { registerForPush, unregisterPush } from '@/lib/push';
import { secureStorage } from '@/lib/storage/secureStorage';

import { authenticateBiometric, getBiometricInfo, type BiometricInfo } from './biometrics';

const BIOMETRIC_KEY = 'khatt.biometric';
/** Re-lock with biometrics after the app has been in the background this long. */
const RELOCK_AFTER_MS = 5 * 60_000;

export type AuthStatus = 'loading' | 'signedOut' | 'locked' | 'signedIn';

type AuthValue = {
  status: AuthStatus;
  user: Me | null;
  tenant: Tenant | null;
  biometric: BiometricInfo;
  biometricEnabled: boolean;
  can(...permissions: string[]): boolean;
  signIn(company: string, username: string, password: string): Promise<void>;
  /** The sign-in QR code HR shows a new employee: nothing to type. */
  signInWithInvite(company: string, username: string, inviteToken: string): Promise<void>;
  /** Finishes a first sign-in on this phone with the code its text carried. */
  finishPhoneCheck(company: string, challenge: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  unlock(): Promise<boolean>;
  setBiometricEnabled(on: boolean): Promise<boolean>;
  reload(): Promise<void>;
};

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<Me | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [biometric, setBiometric] = useState<BiometricInfo>({ available: false, label: 'Biometrics', kind: 'none' });
  const [biometricEnabled, setBio] = useState(false);
  const background = useRef<number | null>(null);

  const loadMe = useCallback(async () => {
    const me = await api<{ type: string; user: Me; tenant: Tenant }>('/me');
    setDisplayTimezone(me.tenant.timezone);
    // A new device starts in the language the account uses.
    if (!hasChosenLang() && me.user.language === 'km') setLang('km');
    setUser(me.user);
    setTenant(me.tenant);
    return me;
  }, []);

  const reset = useCallback(() => {
    setUser(null);
    setTenant(null);
    setStatus('signedOut');
    qc.clear();
  }, [qc]);

  useEffect(() => {
    sessionStore.onSignedOut(reset);
    (async () => {
      const [info, bio] = await Promise.all([getBiometricInfo(), secureStorage.get(BIOMETRIC_KEY).catch(() => null)]);
      setBiometric(info);
      const bioOn = bio === '1' && info.available;
      setBio(bioOn);
      const s = await sessionStore.load();
      if (!s) return setStatus('signedOut');
      try {
        await loadMe();
        setStatus(bioOn ? 'locked' : 'signedIn');
        registerForPush().catch(() => undefined);
      } catch {
        await sessionStore.save(null);
        setStatus('signedOut');
      }
    })();
  }, [loadMe, reset]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') background.current = Date.now();
      if (next === 'active' && background.current) {
        const away = Date.now() - background.current;
        background.current = null;
        if (biometricEnabled && away > RELOCK_AFTER_MS) setStatus((s) => (s === 'signedIn' ? 'locked' : s));
        if (away > 60_000) qc.invalidateQueries();
      }
    });
    return () => sub.remove();
  }, [biometricEnabled, qc]);

  const signIn = useCallback(
    async (company: string, username: string, password: string) => {
      qc.clear();
      await apiSignIn(company.trim().toLowerCase(), username.trim(), password);
      await loadMe();
      setStatus('signedIn');
      registerForPush().catch(() => undefined);
    },
    [loadMe, qc],
  );

  const signInWithInvite = useCallback(
    async (company: string, username: string, inviteToken: string) => {
      qc.clear();
      await apiSignInWithInvite(company, username, inviteToken);
      await loadMe();
      setStatus('signedIn');
      registerForPush().catch(() => undefined);
    },
    [loadMe, qc],
  );

  const finishPhoneCheck = useCallback(
    async (company: string, challenge: string, code: string) => {
      qc.clear();
      await apiVerifyPhone(company, challenge, code);
      await loadMe();
      setStatus('signedIn');
      registerForPush().catch(() => undefined);
    },
    [loadMe, qc],
  );

  const signOut = useCallback(async () => {
    await unregisterPush().catch(() => undefined);
    await apiSignOut();
    reset();
  }, [reset]);

  const unlock = useCallback(async () => {
    const ok = await authenticateBiometric(`Unlock ${config.brandName}`);
    if (ok) setStatus('signedIn');
    return ok;
  }, []);

  const setBiometricEnabled = useCallback(
    async (on: boolean) => {
      if (on) {
        if (!biometric.available) return false;
        if (!(await authenticateBiometric(`Turn on ${biometric.label}`))) return false;
      }
      await secureStorage.set(BIOMETRIC_KEY, on ? '1' : '0');
      setBio(on);
      return on;
    },
    [biometric],
  );

  const value = useMemo<AuthValue>(
    () => ({
      status, user, tenant, biometric, biometricEnabled,
      can: (...p) => p.some((x) => user?.permissions.includes(x)),
      signIn, signInWithInvite, finishPhoneCheck, signOut, unlock, setBiometricEnabled,
      reload: async () => void (await loadMe()),
    }),
    [status, user, tenant, biometric, biometricEnabled, signIn, signInWithInvite, finishPhoneCheck, signOut, unlock, setBiometricEnabled, loadMe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

/** The signed-in user; only call inside the signed-in area. */
export function useMe() {
  const { user, tenant } = useAuth();
  if (!user || !tenant) throw new Error('Not signed in');
  return { user, tenant };
}
