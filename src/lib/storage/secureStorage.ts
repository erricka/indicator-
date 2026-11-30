import * as SecureStore from 'expo-secure-store';

/**
 * Secrets (the session token, biometric preference) live in the iOS Keychain /
 * Android Keystore-backed storage. Items are bound to this device and readable
 * only while it is unlocked.
 */
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const secureStorage = {
  get: (key: string) => SecureStore.getItemAsync(key, options),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, options),
  remove: (key: string) => SecureStore.deleteItemAsync(key, options),
};
