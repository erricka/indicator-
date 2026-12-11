/**
 * Small fetch client for the KHCOLO Atten API (OAuth2 password + rotating
 * refresh tokens). Access tokens are short-lived; a 401 triggers one refresh.
 */
import { lang, tr } from './i18n';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';
const STORE = 'khatt.session';

export type Session = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  company: string | null;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public errors: Record<string, string[]> = {},
    /** The whole error answer, e.g. the sign-in challenge with "phone_number_required". */
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let session: Session | null = read();
let refreshing: Promise<Session | null> | null = null;
const listeners = new Set<(s: Session | null) => void>();

function read(): Session | null {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function write(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(STORE, JSON.stringify(next));
    else localStorage.removeItem(STORE);
  } catch {
    /* private mode: keep the session in memory only */
  }
  listeners.forEach((l) => l(next));
}

export const auth = {
  get: () => session,
  subscribe(fn: (s: Session | null) => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  clear: () => write(null),
};

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

async function parseError(res: Response): Promise<ApiError> {
  let body: { error?: string; message?: string; errors?: Record<string, string[]> } & Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const first = body.errors ? Object.values(body.errors)[0]?.[0] : undefined;
  return new ApiError(res.status, body.error ?? String(res.status), first ?? body.message ?? res.statusText, body.errors ?? {}, body);
}

/** iPads (and iPhones asking for the desktop site) call themselves a Mac; a real Mac has no touch screen. */
const touchMac = typeof navigator !== 'undefined' && /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const deviceHeaders: Record<string, string> = touchMac ? { 'X-Touch-Device': '1' } : {};

function post(path: string, body: unknown) {
  return fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': lang, ...deviceHeaders },
    body: JSON.stringify(body),
  });
}

async function startSession(res: Response, company: string | null) {
  if (!res.ok) throw await parseError(res);
  const data = (await res.json()) as TokenResponse;
  write({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000, company });
  return data;
}

/**
 * Throws an ApiError with code "phone_number_required" (its `data` holds the
 * `challenge`) when the person must still confirm the phone number on their profile.
 */
export async function signIn(company: string | null, username: string, password: string) {
  return startSession(await post('/auth/token', { grant_type: 'password', company: company || null, username, password, client: 'web' }), company);
}

/** A code was texted to the profile's number. */
export type PhoneCodeSent = { challenge: string; phone_hint: string; code_length: number; resend_in: number; expires_in: number; message: string };

/** The phone number the person typed: when it is the one on their profile, a code is texted to it. */
export async function confirmPhoneNumber(challenge: string, phone: string): Promise<PhoneCodeSent> {
  const res = await post('/auth/phone/number', { challenge, phone });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as PhoneCodeSent;
}

export async function resendPhoneCode(challenge: string): Promise<PhoneCodeSent> {
  const res = await post('/auth/phone/resend', { challenge });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as PhoneCodeSent;
}

/** The code from the text: finishes signing in. */
export async function verifyPhoneCode(company: string | null, challenge: string, code: string) {
  return startSession(await post('/auth/phone/verify', { challenge, code }), company);
}

async function refresh(): Promise<Session | null> {
  const current = session;
  if (!current) return null;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: current.refresh_token, client: 'web' }),
      });
      if (!res.ok) {
        write(null);
        return null;
      }
      const data = (await res.json()) as TokenResponse;
      const next = { ...current, access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000 };
      write(next);
      return next;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function signOut() {
  const current = session;
  write(null);
  if (current) {
    await fetch(`${BASE}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: current.refresh_token }),
    }).catch(() => undefined);
  }
}

type Options = { method?: string; body?: unknown; query?: Record<string, string | number | boolean | null | undefined> };

function url(path: string, query?: Options['query']) {
  const qs = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  const q = qs.toString();
  return `${BASE}${path}${q ? `?${q}` : ''}`;
}

async function send(path: string, opts: Options, retry = true): Promise<Response> {
  let current = session;
  if (current && current.expires_at - Date.now() < 20_000) current = await refresh();
  const isForm = opts.body instanceof FormData;
  const res = await fetch(url(path, opts.query), {
    method: opts.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      'Accept-Language': lang,
      ...(isForm || opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(current ? { Authorization: `Bearer ${current.access_token}` } : {}),
    },
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
  });
  if (res.status === 401 && retry && current) {
    const next = await refresh();
    if (next) return send(path, opts, false);
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const res = await send(path, opts);
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Files go straight to object storage (MinIO): the API hands out a signed link,
 * the browser PUTs the file there, and the request then carries only the key.
 * The in-browser demo has no storage, so it keeps sending files in the request.
 */
export const DIRECT_FILES = import.meta.env.VITE_DEMO !== '1';

export type UploadPurpose = 'selfie' | 'leave_attachment' | 'correction_attachment' | 'avatar';

const TYPE_BY_EXTENSION: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };

/** Uploads one file straight to storage and returns the key to send with the request. */
export async function uploadFile(purpose: UploadPurpose, file: Blob, name = ''): Promise<string> {
  const type = file.type || TYPE_BY_EXTENSION[name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
  const { data } = await api<{ data: { key: string; url: string; method: string; headers: Record<string, string> } }>('/uploads', {
    method: 'POST', body: { purpose, content_type: type, size: file.size },
  });
  const res = await fetch(data.url, { method: data.method, headers: { ...data.headers, 'Content-Type': type }, body: file }).catch(() => null);
  if (!res?.ok) throw new ApiError(res?.status ?? 0, 'UPLOAD_FAILED', tr('The file could not be uploaded. Check your connection and try again.'));
  return data.key;
}

/** A short-lived link to fetch a protected file straight from storage. */
async function signedLink(path: string, query?: Options['query']) {
  return api<{ url: string; name?: string }>(path, { query: { ...query, link: 1 } });
}

/** Downloads a file (CSV export, attachments) with the current token. */
export async function download(path: string, query?: Options['query'], fallbackName = 'download') {
  if (DIRECT_FILES) {
    const { url: href, name } = await signedLink(path, query);
    const link = document.createElement('a');
    link.href = href;
    link.download = name ?? fallbackName;
    link.click();
    return;
  }
  const res = await send(path, { query });
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/** A URL for a protected image or file (attachment, selfie) to open in a new tab. */
export async function fileUrl(path: string) {
  if (DIRECT_FILES) return (await signedLink(path)).url;
  const res = await send(path, {});
  if (!res.ok) throw await parseError(res);
  return URL.createObjectURL(await res.blob());
}
