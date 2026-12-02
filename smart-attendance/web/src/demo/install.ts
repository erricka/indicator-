import { today } from './clock';
import type { State } from './model';
import { demoState } from './seed';
import { KM_MESSAGES } from './messages';
import { handle } from './server';

/**
 * Turns the page into a self-contained demo: every request to `…/api/v1/…`
 * is answered in the browser from demo data kept in localStorage, so the web
 * app and the phone app (in another frame of the same page) share one company.
 */
export const STATE_KEY = 'khatt.demo.state';

let memory: State | null = null;
function load(): State {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      if (s.version === 3 && s.generatedFor === today()) return s;
    }
  } catch {
    /* storage unavailable: fall back to memory */
  }
  if (memory && memory.generatedFor === today()) return memory;
  const fresh = demoState();
  save(fresh);
  return fresh;
}
function save(s: State) {
  memory = s;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function resetDemo() {
  try {
    localStorage.removeItem(STATE_KEY);
  } catch {
    /* ignore */
  }
  memory = null;
}

/** Like the API: a picture cropped to a square and shrunk (256 px here, to keep the demo's saved state small). */
async function squarePhoto(file: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}

async function readBody(init: RequestInit | undefined, req: Request | null): Promise<Record<string, unknown>> {
  const body = init?.body ?? (req ? await req.clone().text() : undefined);
  if (!body) return {};
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of body.entries()) out[k] = typeof v === 'string' ? v : k === 'photo' ? await squarePhoto(v) : true;
    return out;
  }
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export function installDemoApi() {
  const w = globalThis as typeof globalThis & { __khattDemo?: boolean };
  if (w.__khattDemo) return;
  w.__khattDemo = true;
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input), globalThis.location?.href ?? 'http://demo.local/');
    const at = url.pathname.indexOf('/api/v1/');
    if (at < 0) return realFetch(input, init);
    const path = url.pathname.slice(at + '/api/v1'.length).replace(/\/$/, '');
    const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers);
    const body = method === 'GET' ? {} : await readBody(init, req);
    const state = load();
    const result = handle(state, method, path, url.searchParams, body, headers.get('Authorization'));
    const msg = (result.json as { message?: string } | undefined)?.message;
    if (headers.get('Accept-Language')?.startsWith('km') && msg && KM_MESSAGES[msg]) (result.json as { message: string }).message = KM_MESSAGES[msg];
    if (method !== 'GET') save(state);
    if (result.status === 404 || (result.status ?? 200) >= 500) console.warn('[demo api]', method, path, result.status, JSON.stringify(result.json));
    await new Promise((r) => setTimeout(r, 120 + Math.random() * 180));
    if (result.status === 204) return new Response(null, { status: 204 });
    if (result.bytes !== undefined) return new Response(result.bytes as BodyInit, { status: result.status ?? 200, headers: result.headers });
    if (result.text !== undefined) return new Response(result.text, { status: result.status ?? 200, headers: result.headers });
    return new Response(JSON.stringify(result.json ?? {}), { status: result.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
}

/** Calls `fn` when another frame of the demo changes the shared data. */
export function onDemoChange(fn: () => void) {
  if (typeof window === 'undefined') return () => undefined;
  const h = (e: StorageEvent) => e.key === STATE_KEY && fn();
  window.addEventListener('storage', h);
  return () => window.removeEventListener('storage', h);
}
