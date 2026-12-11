import { type Href, router } from 'expo-router';

/**
 * Goes back, or to `fallback` when there is nothing to go back to (the screen
 * was opened from a notification or a link), so the person never stays stuck
 * on a form they have already sent.
 */
export function goBack(fallback: Href = '/'): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
}
