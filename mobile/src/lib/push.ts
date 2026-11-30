import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from '@/lib/api/client';

/**
 * Push notifications through Expo's push service (APNs on iOS, FCM on Android).
 * The device's Expo push token is registered with the API after sign-in; the
 * server sends leave decisions, reminders and announcements to it.
 */
let registeredToken: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

export async function registerForPush(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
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
  if (status !== 'granted') return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const token = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
  await api('/devices', { method: 'POST', body: { token, platform: Platform.OS, device_name: Device.modelName ?? undefined } });
  registeredToken = token;
  return token;
}

export async function unregisterPush() {
  if (!registeredToken) return;
  await api('/devices', { method: 'DELETE', body: { token: registeredToken } });
  registeredToken = null;
}
