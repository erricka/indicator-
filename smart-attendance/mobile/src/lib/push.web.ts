/**
 * Notifications in the browser version (served at /app): Firebase Web Push. A small
 * service worker (public/push-sw.js) shows them while the page is closed. The
 * server says whether it is set up (GET /devices/web-push); until then, and in
 * browsers that cannot do it, this does nothing and the app shows its own list.
 */
import Constants from 'expo-constants';
import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';

import { api } from '@/lib/api/client';

type WebPushSettings = { enabled: false } | { enabled: true; firebase: FirebaseOptions; vapid_key: string };

export type PushData = Record<string, unknown>;
/** 'install': an iPhone shows notifications only for apps added to the Home Screen. */
export type AlertPermission = 'granted' | 'ask' | 'blocked' | 'install' | 'unsupported';

let settings: Promise<WebPushSettings> | undefined;
let registeredToken: string | null = null;
let serverPushes = false;
let registration: Promise<string | null> | undefined;
let signingOut = false;

const base = `${String(Constants.expoConfig?.experiments?.baseUrl ?? '').replace(/\/+$/, '')}/`;

const browserCanPush = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const onIphone = () =>
  typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const fromHomeScreen = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function loadSettings() {
  settings ??= api<WebPushSettings>('/devices/web-push').catch((): WebPushSettings => {
    settings = undefined;
    return { enabled: false };
  });
  return settings;
}

/** The service worker, ready to receive (getToken needs an active one). */
async function workerRegistration() {
  await navigator.serviceWorker.register(`${base}push-sw.js`, { scope: base });
  return navigator.serviceWorker.ready;
}

// Why this browser is not connected (shown on the card and sent to the server log).
let problem: string | null = null;
const reported = new Set<string>();

function fail(stage: string, error?: unknown) {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : error ? String(error) : '';
  problem = detail ? `${stage} (${detail})` : stage;
  if (!reported.has(problem)) {
    reported.add(problem);
    void api('/devices/web-push/report', {
      method: 'POST',
      body: { stage, detail: detail.slice(0, 300), permission: 'Notification' in window ? Notification.permission : 'none', home_screen: fromHomeScreen() },
    }).catch(() => undefined);
  }
  return null;
}

/** Why notifications are allowed but this browser could not connect, if so. */
export const pushProblem = () => problem;

async function preparePush() {
  if (signingOut) return null;
  // A browser without push (such as Safari on iPhone outside the Home Screen) is normal: the card says what to do.
  if (!browserCanPush() || Notification.permission !== 'granted') return null;
  const web = await loadSettings();
  if (!web.enabled) return null;
  if (!(await isSupported().catch(() => false))) return fail('firebase-unsupported');
  let worker: ServiceWorkerRegistration;
  try {
    worker = await workerRegistration();
  } catch (e) {
    return fail('worker-failed', e);
  }
  let token: string;
  try {
    const app = getApps()[0] ?? initializeApp(web.firebase);
    token = await getToken(getMessaging(app), { vapidKey: web.vapid_key, serviceWorkerRegistration: worker });
  } catch (e) {
    return fail('token-failed', e);
  }
  if (!token) return fail('token-empty');
  if (signingOut) return null;
  try {
    const saved = await api<{ push?: boolean }>('/devices', { method: 'POST', body: { token, platform: 'web' } });
    serverPushes = saved?.push === true;
  } catch (e) {
    return fail('save-failed', e);
  }
  problem = null;
  const previous = registeredToken;
  registeredToken = token;
  if (previous && previous !== token) await api('/devices', { method: 'DELETE', body: { token: previous } });
  return token;
}

function queueRegistration(operation: () => Promise<string | null>) {
  registration = (registration ?? Promise.resolve(null)).catch(() => null).then(operation);
  return registration;
}

/** Connects this browser to the server, once notifications are allowed (it never asks by itself). */
export function registerForPush() {
  signingOut = false;
  return queueRegistration(preparePush);
}

export async function unregisterPush() {
  signingOut = true;
  await registration?.catch(() => undefined);
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  serverPushes = false;
  await api('/devices', { method: 'DELETE', body: { token } });
}

/** Whether the server can reach this browser by push. */
export const pushRegistered = () => registeredToken !== null && serverPushes;

export async function alertPermission(): Promise<AlertPermission> {
  const web = await loadSettings();
  if (!web.enabled) return 'unsupported';
  if (!browserCanPush()) return onIphone() && !fromHomeScreen() ? 'install' : 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.permission === 'denied' ? 'blocked' : 'ask';
}

/** Asks the browser (straight away, while the tap still counts) and connects it to the server. */
export async function allowAlerts(): Promise<AlertPermission> {
  if (browserCanPush() && Notification.permission === 'default') await Notification.requestPermission();
  const after = await alertPermission();
  if (after === 'granted') await registerForPush().catch(() => null);
  return after;
}

/** Shows a notification from the page itself (when the server cannot push). */
export async function showOnPhone(title: string, body: string, data: PushData) {
  if (!browserCanPush() || Notification.permission !== 'granted') return;
  const sw = await workerRegistration().catch(() => null);
  const tag = typeof data.notification_id === 'string' ? data.notification_id : undefined;
  const icon = `${base}apple-touch-icon.png`;
  await sw?.showNotification(title, { body, data, tag, icon, badge: icon, vibrate: [200, 100, 200], renotify: Boolean(tag) } as NotificationOptions).catch(() => undefined);
}

/** Calls `fn` whenever a push arrives while this page is open (to refresh the list). */
export function onPushReceived(fn: () => void) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
  const onMessage = (event: MessageEvent) => {
    if (event.data?.type === 'khatt-push-received') fn();
  };
  navigator.serviceWorker.addEventListener('message', onMessage);
  return () => navigator.serviceWorker.removeEventListener('message', onMessage);
}

/** Opens the notification that was tapped: in this page, or in the one the tap opened. */
export function listenForPush(open: (data: PushData) => void) {
  if (typeof window === 'undefined') return undefined;
  const opened = new URLSearchParams(window.location.search).get('notification');
  if (opened) {
    const url = new URL(window.location.href);
    url.searchParams.delete('notification');
    window.history.replaceState(window.history.state, '', url.href);
    setTimeout(() => open({ notification_id: opened }), 0);
  }
  if (!('serviceWorker' in navigator)) return undefined;
  const onMessage = (event: MessageEvent) => {
    if (event.data?.type === 'khatt-push-open' && event.data.data) open(event.data.data as PushData);
  };
  navigator.serviceWorker.addEventListener('message', onMessage);
  return () => navigator.serviceWorker.removeEventListener('message', onMessage);
}
