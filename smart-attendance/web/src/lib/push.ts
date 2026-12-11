/**
 * Notifications on the computer's (or phone's) screen while the website is closed:
 * Firebase Web Push, shown by public/push-sw.js. The server says whether it is set
 * up (GET /devices/web-push); until then this does nothing.
 */
import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { api } from './api';

type WebPushSettings = { enabled: false } | { enabled: true; firebase: FirebaseOptions; vapid_key: string };
/** 'install': an iPhone shows notifications only for sites added to the Home Screen. */
export type AlertPermission = 'granted' | 'ask' | 'blocked' | 'install' | 'unsupported';

let settings: Promise<WebPushSettings> | undefined;
let registeredToken: string | null = null;

const browserCanPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const onIphone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const fromHomeScreen = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function loadSettings() {
  settings ??= api<WebPushSettings>('/devices/web-push').catch((): WebPushSettings => {
    settings = undefined;
    return { enabled: false };
  });
  return settings;
}

/** Connects this browser to the server, once notifications are allowed (it never asks by itself). */
export async function registerForPush(): Promise<string | null> {
  if (!browserCanPush() || Notification.permission !== 'granted') return null;
  const web = await loadSettings();
  if (!web.enabled || !(await isSupported())) return null;
  const app = getApps()[0] ?? initializeApp(web.firebase);
  const worker = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
  const token = await getToken(getMessaging(app), { vapidKey: web.vapid_key, serviceWorkerRegistration: worker });
  if (!token) return null;
  await api('/devices', { method: 'POST', body: { token, platform: 'web' } });
  registeredToken = token;
  return token;
}

export async function unregisterPush() {
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  await api('/devices', { method: 'DELETE', body: { token } }).catch(() => undefined);
}

export async function alertPermission(): Promise<AlertPermission> {
  const web = await loadSettings();
  if (!web.enabled) return 'unsupported';
  if (!browserCanPush()) return onIphone() && !fromHomeScreen() ? 'install' : 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.permission === 'denied' ? 'blocked' : 'ask';
}

/** Asks the browser (straight away, while the click still counts) and connects it to the server. */
export async function allowAlerts(): Promise<AlertPermission> {
  if (browserCanPush() && Notification.permission === 'default') await Notification.requestPermission();
  const after = await alertPermission();
  if (after === 'granted') await registerForPush().catch(() => null);
  return after;
}

/** Calls `open` with the id of a notification that was clicked on the screen. */
export function listenForPush(open: (id: string) => void) {
  const opened = new URLSearchParams(window.location.search).get('notification');
  if (opened) {
    const url = new URL(window.location.href);
    url.searchParams.delete('notification');
    window.history.replaceState(window.history.state, '', url.href);
    setTimeout(() => open(opened), 0);
  }
  if (!('serviceWorker' in navigator)) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    const id = event.data?.type === 'khatt-push-open' ? event.data.data?.notification_id : null;
    if (typeof id === 'string' && id) open(id);
  };
  navigator.serviceWorker.addEventListener('message', onMessage);
  return () => navigator.serviceWorker.removeEventListener('message', onMessage);
}
