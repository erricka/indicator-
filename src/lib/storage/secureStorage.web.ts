/**
 * Web preview only. Browsers have no keychain, so the web build keeps the
 * session in localStorage. The shipped iOS / Android apps use secureStorage.ts.
 */
const safe = <T,>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export const secureStorage = {
  get: async (key: string) => safe(() => globalThis.localStorage?.getItem(key) ?? null, null),
  set: async (key: string, value: string) => safe(() => globalThis.localStorage?.setItem(key, value), undefined),
  remove: async (key: string) => safe(() => globalThis.localStorage?.removeItem(key), undefined),
};
