import type { Query } from '@tanstack/react-query';
import { ApiError } from './api';

/**
 * Polling: screens that are open fetch the latest data on their own every few
 * seconds, so nobody has to refresh the page. It pauses while the browser tab is
 * hidden and starts again when it is shown.
 */
export const LIVE_REFRESH_MS = 10_000;

/** Month-wide reports and logs: heavier for the server, so less often. */
export const SLOW_REFRESH_MS = 60_000;

/**
 * Not polled: lists that rarely change, data behind a form being edited (a refresh
 * would overwrite what is being typed), QR codes that change on every fetch, and
 * search-as-you-type.
 */
const NOT_POLLED = new Set([
  'me', 'shifts', 'timetables', 'locations', 'leave-types', 'correction-types', 'holidays',
  'settings', 'tenant', 'invite', 'site-qr', 'quick-people', 'leave-approver',
]);
// Departments carry head counts that change when someone is added or removed.
const SLOW = new Set(['departments', 'monthly', 'daily', 'sheets', 'grid', 'trend', 'my-grid', 'my-monthly', 'audit-log', 'audits', 'tenant-activity', 'monitoring']);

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
