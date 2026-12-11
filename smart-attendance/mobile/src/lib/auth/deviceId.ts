import { uuid } from 'expo';

import { secureStorage } from '@/lib/storage/secureStorage';

const KEY = 'khatt.device.id';
let cached: string | null = null;

/**
 * A random ID made the first time the app runs on this phone. The server
 * remembers which phones confirmed the profile's number by receiving its text.
 * Reinstalling the app makes a new ID, so that phone is checked again.
 */
export async function deviceId(): Promise<string> {
  if (cached) return cached;
  try {
    cached = await secureStorage.get(KEY);
  } catch {
    cached = null;
  }
  if (!cached) {
    cached = `${uuid.v4()}${uuid.v4()}`.replace(/-/g, '');
    await secureStorage.set(KEY, cached).catch(() => undefined);
  }
  return cached;
}
