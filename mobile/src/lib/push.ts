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

export function listenForPush(open: (screen: string) => void) {
  let active = true;
  const openScreen = (screen: unknown) => {
    if (active && typeof screen === 'string') open(screen);
  };
  const local = Notifications.addNotificationResponseReceivedListener((response) => {
    const { data } = response.notification.request.content;
    if (data?.fcmForeground) openScreen(data.screen);
  });
  let stopOpened: (() => void) | undefined;
  let stopForeground: (() => void) | undefined;
  try {
    const messaging = getMessaging();
    stopOpened = onNotificationOpenedApp(messaging, (message) => openScreen(message.data?.screen));
    void getInitialNotification(messaging).then((message) => openScreen(message?.data?.screen)).catch(() => undefined);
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
