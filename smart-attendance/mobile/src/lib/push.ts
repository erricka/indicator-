import {
  getInitialNotification, getMessaging, getToken, onMessage, onNotificationOpenedApp, onTokenRefresh,
} from '@react-native-firebase/messaging';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from '@/lib/api/client';

let registeredToken: string | null = null;
let stopRefreshing: (() => void) | undefined;
let registration: Promise<string | null> | undefined;
let signingOut = false;

Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    // Android foreground FCM messages are displayed by our local notification.
    const show = Platform.OS !== 'android' || !(request.trigger && 'type' in request.trigger && request.trigger.type === 'push');
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

async function saveToken(token: string) {
  if (signingOut) return null;
  await api('/devices', { method: 'POST', body: { token, platform: Platform.OS } });
  const previous = registeredToken;
  registeredToken = token;
  if (previous && previous !== token) {
    await api('/devices', { method: 'DELETE', body: { token: previous } });
  }
  return token;
}

async function preparePush() {
  if (!Device.isDevice) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Attendance',
      // eslint-disable-next-line import/namespace -- enum re-exported by expo-notifications
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#2463EB',
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted' || signingOut) return null;

  const messaging = getMessaging();
  const token = await saveToken(await getToken(messaging));
  if (!signingOut && !stopRefreshing) {
    stopRefreshing = onTokenRefresh(messaging, (nextToken) => {
      void queueRegistration(() => saveToken(nextToken)).catch(() => undefined);
    });
  }
  return token;
}

function queueRegistration(operation: () => Promise<string | null>) {
  registration = (registration ?? Promise.resolve(null)).catch(() => null).then(operation);
  return registration;
}

export function registerForPush() {
  signingOut = false;
  return queueRegistration(preparePush);
}

export async function unregisterPush() {
  signingOut = true;
  stopRefreshing?.();
  stopRefreshing = undefined;
  await registration?.catch(() => undefined);
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  await api('/devices', { method: 'DELETE', body: { token } });
}

/** Whether the server can reach this phone by push (Firebase is set up and the phone is registered). */
export const pushRegistered = () => registeredToken !== null;

/** Shows a notification on the phone from the app itself (when push is not set up). */
export async function showOnPhone(title: string, body: string, data: Record<string, unknown>) {
  if (!Device.isDevice) return;
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;
  await Notifications.scheduleNotificationAsync({ content: { title, body, data: { ...data, localAlert: true } }, trigger: Platform.OS === 'android' ? { channelId: 'default' } : null });
}

export type PushData = Record<string, unknown>;

export function listenForPush(open: (data: PushData) => void) {
  let active = true;
  const openScreen = (data: PushData | undefined) => {
    if (active && data && (typeof data.screen === 'string' || typeof data.notification_id === 'string')) open(data);
  };
  const local = Notifications.addNotificationResponseReceivedListener((response) => {
    const { data } = response.notification.request.content;
    if (data?.fcmForeground || data?.localAlert) openScreen(data);
  });
  let stopOpened: (() => void) | undefined;
  let stopForeground: (() => void) | undefined;
  try {
    const messaging = getMessaging();
    stopOpened = onNotificationOpenedApp(messaging, (message) => openScreen(message.data));
    void getInitialNotification(messaging).then((message) => openScreen(message?.data ?? undefined)).catch(() => undefined);
    if (Platform.OS === 'android') {
      stopForeground = onMessage(messaging, async ({ notification, data }) => {
        if (!notification) return;
        await Notifications.scheduleNotificationAsync({
          content: { title: notification.title, body: notification.body, data: { ...data, fcmForeground: true } },
          trigger: { channelId: 'default' },
        }).catch(() => undefined);
      });
    }
  } catch {
    // Firebase is optional in development builds without native Firebase configuration.
  }
  return () => {
    active = false;
    local.remove();
    stopOpened?.();
    stopForeground?.();
  };
}
