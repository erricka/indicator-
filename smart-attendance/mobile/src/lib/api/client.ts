import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';

import { config } from '@/config';
import { deviceId } from '@/lib/auth/deviceId';
import { deviceHeaders } from '@/lib/device/isComputer';
import { smsRetriever } from '@/lib/auth/smsRetriever';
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
    /** The whole error body, for answers that carry more than a message. */
    public data: Record<string, unknown> = {},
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
  let body: { error?: string; message?: string; errors?: Record<string, string[]> } & Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const first = body.errors ? Object.values(body.errors)[0]?.[0] : undefined;
  return new ApiError(res.status, body.error ?? String(res.status), first ?? body.message ?? 'Something went wrong.', body.errors ?? {}, body);
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

/** Signing in, step 2: the person must type the phone number on their profile. */
export type PhoneNumberStep = { challenge: string; expires_in: number; message: string };

/** Signing in, step 3: a text with a code went to the profile's number. */
export type PhoneCheck = { challenge: string; phone_hint: string; code_length: number; resend_in: number; expires_in: number; message: string };

async function post(path: string, body: unknown): Promise<Response> {
  try {
    return await fetch(`${config.apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': getLang(), ...deviceHeaders() },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', "Can't reach the server. Check your internet connection.");
  }
}

async function startSession(res: Response, company: string) {
  if (!res.ok) throw await toError(res);
  const data = (await res.json()) as TokenResponse;
  await sessionStore.save({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000, company });
}

/**
 * Throws an ApiError with code "phone_number_required" (its `data` is a PhoneNumberStep)
 * when the person must still confirm the phone number on their profile.
 */
export async function signIn(company: string, username: string, password: string) {
  await grant(company, { grant_type: 'password', username, password });
}

/** The sign-in QR code from HR: company, employee ID and a one-time code. */
export async function signInWithInvite(company: string, username: string, inviteToken: string) {
  await grant(company, { grant_type: 'invite', username, invite_token: inviteToken });
}

async function grant(company: string, fields: Record<string, string>) {
  const res = await post('/auth/token', {
    ...fields, company, client: 'mobile',
    device_id: await deviceId(), platform: Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'web',
    app_hash: smsRetriever.appHash() ?? undefined,
  });
  await startSession(res, company);
}

/** The phone number the person typed: when it is the one on their profile, a code is texted to it. */
export async function confirmPhoneNumber(challenge: string, phone: string): Promise<PhoneCheck> {
  // Android: listen before asking, so a text that arrives quickly is not missed.
  if (smsRetriever.available()) await smsRetriever.start();
  const res = await post('/auth/phone/number', { challenge, phone });
  if (!res.ok) throw await toError(res);
  return (await res.json()) as PhoneCheck;
}

/** Last step: the code from the text (filled in by the phone, or typed). */
export async function verifyPhone(company: string, challenge: string, code: string) {
  await startSession(await post('/auth/phone/verify', { challenge, code }), company);
}

export async function resendPhoneCode(challenge: string): Promise<PhoneCheck> {
  if (smsRetriever.available()) await smsRetriever.start();
  const res = await post('/auth/phone/resend', { challenge });
  if (!res.ok) throw await toError(res);
  return (await res.json()) as PhoneCheck;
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
        ...deviceHeaders(),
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
  if (!res.ok) {
    const error = await toError(res);
    if (error.code === 'PHONE_CHECK_REQUIRED') {
      // This session began before the phone check: sign in again to confirm the number.
      await sessionStore.save(null);
      onSignedOut?.();
    }
    throw error;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** The URL and auth header for a protected file (attachment, selfie). */
export function authorizedSource(path: string) {
  return { uri: url(path), headers: session ? { Authorization: `Bearer ${session.access_token}` } : undefined };
}
