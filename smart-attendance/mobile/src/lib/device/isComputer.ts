import { Platform } from 'react-native';

/**
 * iPads, and iPhones asking for the desktop site, describe themselves as a Mac.
 * A real Mac has no touch screen, so a "Mac" with one is a phone or tablet.
 */
export function isTouchMac(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  return /Macintosh/i.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1;
}

/** Sent with every request so the server can tell such a device from a Mac. */
export function deviceHeaders(): Record<string, string> {
  return isTouchMac() ? { 'X-Touch-Device': '1' } : {};
}
