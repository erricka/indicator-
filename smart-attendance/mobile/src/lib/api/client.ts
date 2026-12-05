import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';

import { config } from '@/config';
import { getLang } from '@/lib/i18n';
import { secureStorage } from '@/lib/storage/secureStorage';

/**
 * Client for the KHCOLO Atten API: OAuth2 password grant, short-lived JWT
 * access tokens and rotating refresh tokens kept in the device keychain.
 */
const KEY = 'khatt.phone.session';

export type Session = { access_token: string; refresh_token: string; expires_at: number; company: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public errors: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

let session: Session | null = null;
let refreshing: Promise<Session | null> | null = null;
let onSignedOut: (() => void) | null = null;

export const sessionStore = {
  async load() {
    try {
      const raw = await secureStorage.get(KEY);
      session = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      session = null;
    }
    return session;
  },
  get: () => session,
  async save(next: Session | null) {
    session = next;
    if (next) await secureStorage.set(KEY, JSON.stringify(next));
    else await secureStorage.remove(KEY).catch(() => undefined);
  },
  /** Called when the refresh token is rejected (signed out elsewhere, password changed). */
  onSignedOut(fn: () => void) {
    onSignedOut = fn;
  },
};

async function toError(res: Response): Promise<ApiError> {
  let body: { error?: string; message?: string; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const first = body.errors ? Object.values(body.errors)[0]?.[0] : undefined;
  return new ApiError(res.status, body.error ?? String(res.status), first ?? body.message ?? 'Something went wrong.', body.errors ?? {});
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

export async function signIn(company: string, username: string, password: string) {
  let res: Response;
  try {
    res = await fetch(`${config.apiUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': getLang() },
      body: JSON.stringify({ grant_type: 'password', company, username, password, client: 'mobile' }),
    });
  } catch {
    throw new ApiError(0, 'network', "Can't reach the server. Check your internet connection.");
  }
  if (!res.ok) throw await toError(res);
  const data = (await res.json()) as TokenResponse;
  await sessionStore.save({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000, company });
}

async function refresh(): Promise<Session | null> {
  const current = session;
  if (!current) return null;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${config.apiUrl}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: current.refresh_token, client: 'mobile' }),
      });
      if (res.status === 400 || res.status === 401 || res.status === 422) {
        await sessionStore.save(null);
        onSignedOut?.();
        return null;
      }
      if (!res.ok) return current;
      const data = (await res.json()) as TokenResponse;
      const next = { ...current, access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000 };
      await sessionStore.save(next);
      return next;
    } catch {
      return current;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function signOut() {
  const current = session;
  await sessionStore.save(null);
  if (current) {
    fetch(`${config.apiUrl}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: current.refresh_token }),
    }).catch(() => undefined);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;
type Options = { method?: string; body?: unknown; query?: Query };

function url(path: string, query?: Query) {
  const parts = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return `${config.apiUrl}${path}${parts.length ? `?${parts.join('&')}` : ''}`;
}

async function send(path: string, opts: Options, retry = true): Promise<Response> {
  let current = session;
  if (current && current.expires_at - Date.now() < 30_000) current = await refresh();
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  let res: Response;
  try {
    const request = isForm && Platform.OS !== 'web' ? expoFetch : fetch;
    res = await request(url(path, opts.query), {
      method: opts.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        'Accept-Language': getLang(),
        ...(isForm || opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(current ? { Authorization: `Bearer ${current.access_token}` } : {}),
      },
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'network', "Can't reach the server. Check your internet connection.");
  }
  if (res.status === 401 && retry && current) {
    const next = await refresh();
    if (next) return send(path, opts, false);
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const res = await send(path, opts);
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** The URL and auth header for a protected file (attachment, selfie). */
export function authorizedSource(path: string) {
  return { uri: url(path), headers: session ? { Authorization: `Bearer ${session.access_token}` } : undefined };
}
