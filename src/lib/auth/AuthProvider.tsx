import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { config } from '@/config';
import { api, ApiError, type StaffProfile } from '@/lib/api';
import { secureStorage } from '@/lib/storage/secureStorage';

import { authenticateBiometric, getBiometricInfo, type BiometricInfo } from './biometrics';

const TOKEN_KEY = 'sa.session.token';
const BIOMETRIC_KEY = 'sa.biometric.enabled';
const PROFILE_CACHE_KEY = 'sa.profile.cache';
/** Re-lock with biometrics after the app has been in the background this long. */
const RELOCK_AFTER_MS = 60_000;

export type AuthStatus = 'loading' | 'signedOut' | 'locked' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  token: string | null;
  user: StaffProfile | null;
  biometric: BiometricInfo;
  biometricEnabled: boolean;
  /** `login` is an employee ID or email. With `remember` off the session ends when the app closes. */
  signIn(login: string, password: string, remember?: boolean): Promise<void>;
  signOut(): Promise<void>;
  /** Biometric unlock of a stored session. Returns true on success. */
  unlock(): Promise<boolean>;
  /** Turning it on asks for a biometric check first. Returns the new state. */
  setBiometricEnabled(enabled: boolean): Promise<boolean>;
  setUser(user: StaffProfile): void;
  /** Signs out locally when the backend says the session is no longer valid. */
  handleAuthError(error: unknown): boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUserState] = useState<StaffProfile | null>(null);
  const [biometric, setBiometric] = useState<BiometricInfo>({ available: false, label: 'Biometrics', kind: 'none' });
  const [biometricEnabled, setBiometricEnabledState] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  const setUser = useCallback((next: StaffProfile) => {
    setUserState(next);
    AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const clearSession = useCallback(async () => {
    setToken(null);
    setUserState(null);
    setStatus('signedOut');
    await Promise.all([
      secureStorage.remove(TOKEN_KEY),
      AsyncStorage.removeItem(PROFILE_CACHE_KEY),
    ]).catch(() => undefined);
  }, []);

  // Restore a saved session on launch.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [bio, savedToken, bioPref] = await Promise.all([
        getBiometricInfo(),
        secureStorage.get(TOKEN_KEY).catch(() => null),
        secureStorage.get(BIOMETRIC_KEY).catch(() => null),
      ]);
      if (cancelled) return;
      setBiometric(bio);
      const bioOn = bio.available && bioPref === '1';
      setBiometricEnabledState(bioOn);
      if (!savedToken) {
        setStatus('signedOut');
        return;
      }

      let profile: StaffProfile | null = null;
      try {
        profile = await api.getProfile(savedToken);
        AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile)).catch(() => undefined);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'UNAUTHORIZED') {
          if (!cancelled) await clearSession();
          return;
        }
        // Offline: fall back to the cached profile so the app still opens.
        const cached = await AsyncStorage.getItem(PROFILE_CACHE_KEY).catch(() => null);
        profile = cached ? (JSON.parse(cached) as StaffProfile) : null;
      }
      if (cancelled) return;
      if (!profile) {
        setStatus('signedOut');
        return;
      }
      setToken(savedToken);
      setUserState(profile);
      setStatus(bioOn ? 'locked' : 'signedIn');
    })();
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  // Lock again after time in the background when biometric unlock is on.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundedAt.current = Date.now();
      } else if (next === 'active' && backgroundedAt.current != null) {
        const away = Date.now() - backgroundedAt.current;
        backgroundedAt.current = null;
        if (biometricEnabled && away > RELOCK_AFTER_MS) {
          setStatus((s) => (s === 'signedIn' ? 'locked' : s));
        }
      }
    });
    return () => sub.remove();
  }, [biometricEnabled]);

  const signIn = useCallback(
    async (login: string, password: string, remember = true) => {
      const session = await api.signIn(login, password);
      if (remember) await secureStorage.set(TOKEN_KEY, session.token);
      else await secureStorage.remove(TOKEN_KEY).catch(() => undefined);
      setToken(session.token);
      setUser(session.user);
      setStatus('signedIn');
    },
    [setUser],
  );

  const signOut = useCallback(async () => {
    const current = token;
    await clearSession();
    if (current) await api.signOut(current).catch(() => undefined);
  }, [token, clearSession]);

  const unlock = useCallback(async () => {
    const ok = await authenticateBiometric(`Unlock ${config.brandName}`);
    if (ok) setStatus('signedIn');
    return ok;
  }, []);

  const setBiometricEnabled = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        if (!biometric.available) return false;
        const ok = await authenticateBiometric(`Enable ${biometric.label}`);
        if (!ok) return false;
      }
      await secureStorage.set(BIOMETRIC_KEY, enabled ? '1' : '0');
      setBiometricEnabledState(enabled);
      return enabled;
    },
    [biometric],
  );

  const handleAuthError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') {
        clearSession();
        return true;
      }
      return false;
    },
    [clearSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      token,
      user,
      biometric,
      biometricEnabled,
      signIn,
      signOut,
      unlock,
      setBiometricEnabled,
      setUser,
      handleAuthError,
    }),
    [status, token, user, biometric, biometricEnabled, signIn, signOut, unlock, setBiometricEnabled, setUser, handleAuthError],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** For screens rendered only while signed in. */
export function useSession() {
  const auth = useAuth();
  if (!auth.token || !auth.user) throw new Error('useSession used without a signed-in user');
  return { ...auth, token: auth.token, user: auth.user };
}
