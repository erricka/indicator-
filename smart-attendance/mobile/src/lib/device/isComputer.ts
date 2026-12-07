import { Platform } from 'react-native';

/**
 * True for the phone app opened in a computer's browser. Checking in and out
 * is only allowed on a phone (the server refuses computers too).
 */
export function isComputer(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPod|iPad|Mobile|Windows Phone/i.test(ua)) return false;
  return /Windows NT|Macintosh|Mac OS X|X11|CrOS|Linux x86_64/i.test(ua);
}
