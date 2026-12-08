import type { Query } from '@tanstack/react-query';

import { ApiError } from '@/lib/api/client';

/**
 * Polling: screens that are open fetch the latest data on their own every few
 * seconds. It pauses while the app is in the background and fetches again as soon
 * as it comes back to the front.
 */
export const LIVE_REFRESH_MS = 10_000;

/** Month-wide reports: heavier for the server, so less often. */
export const SLOW_REFRESH_MS = 60_000;

/** Not polled: lists that rarely change and the app-update check. */
const NOT_POLLED = new Set(['app-latest', 'leave-types', 'correction-types', 'timetables', 'holidays', 'approver']);
// Departments carry head counts that change when someone is added or removed.
const SLOW = new Set(['grid', 'departments']);

/** The default refresh interval for every query; a query can still set its own. */
export function refreshInterval(query: Query): number | false {
  // Refused (signed out, no permission, not found): asking again will not help.
  const error = query.state.error;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  const key = query.queryKey[0];
  if (typeof key === 'string' && NOT_POLLED.has(key)) return false;
  if (typeof key === 'string' && SLOW.has(key)) return SLOW_REFRESH_MS;
  return LIVE_REFRESH_MS;
}
