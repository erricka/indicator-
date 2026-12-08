import { Platform } from 'react-native';

/**
 * iPads, and iPhones asking for the desktop site, describe themselves as a Mac.
 * A real Mac has no touch screen, so a "Mac" with one is a phone or tablet.
 */
export function isTouchMac(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  return /Macintosh/i.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1;
}

/** Sent with sign-in and clock-in so the server can tell such a device from a Mac. */
export function deviceHeaders(): Record<string, string> {
  return isTouchMac() ? { 'X-Touch-Device': '1' } : {};
}

/**
 * True for the phone app opened in a computer's browser. Checking in and out
 * is only allowed on a phone (the server refuses computers too).
 */
export function isComputer(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPod|iPad|Mobile|Windows Phone/i.test(ua) || isTouchMac()) return false;
  return /Windows NT|Macintosh|Mac OS X|X11|CrOS|Linux x86_64/i.test(ua);
}
