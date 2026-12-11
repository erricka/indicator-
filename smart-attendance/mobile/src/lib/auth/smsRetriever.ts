import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type Native = {
  isAvailable(): boolean;
  getAppHash(): string | null;
  start(): Promise<boolean>;
  takeMessage(): string | null;
  stop(): void;
  addListener(event: 'onMessage', fn: (e: { message: string }) => void): { remove(): void };
  addListener(event: 'onTimeout', fn: () => void): { remove(): void };
};

/** Android only; missing in Expo Go, on iPhone and on the web. */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('SmsRetriever') : null;

function safely<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export const smsRetriever = {
  /** True when this phone can read the sign-in text by itself (Android with Google Play services). */
  available: () => !!native && safely(() => native.isAvailable(), false),
  appHash: () => (native ? safely(() => native.getAppHash(), null) : null),
  start: async () => (native ? native.start().catch(() => false) : false),
  /** Calls `onMessage` with the next text meant for this app (also one that already arrived). */
  listen(onMessage: (message: string) => void, onTimeout?: () => void) {
    if (!native) return () => undefined;
    const subs = [native.addListener('onMessage', (e) => onMessage(e.message)), native.addListener('onTimeout', () => onTimeout?.())];
    const early = safely(() => native.takeMessage(), null);
    if (early) onMessage(early);
    return () => subs.forEach((s) => s.remove());
  },
  stop: () => native && safely(() => native.stop(), undefined),
};
