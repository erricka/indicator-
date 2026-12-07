import { useSyncExternalStore } from 'react';

/** Result handed from the QR scanner back to the screen that opened it. */
type Listener = (value: string) => void;
let listener: Listener | null = null;

export const scanBus = {
  listen(fn: Listener) {
    listener = fn;
    return () => {
      if (listener === fn) listener = null;
    };
  },
  emit(value: string) {
    listener?.(value);
  },
};

/**
 * `khatt-invite:{company}:{employee_code}:{token}` from HR's sign-in QR code.
 * With the one-time token the app signs the person in straight away; older
 * codes without it only fill in the company and employee ID.
 */
export function parseInvite(value: string) {
  const m = /^khatt-invite:([a-z0-9-]+):(.+?)(?::([0-9a-f]{32}))?$/.exec(value.trim());
  return m ? { company: m[1], employeeCode: m[2], token: m[3] ?? null } : null;
}

/**
 * The scanner screen is only offered once someone signed out asks for it
 * ("Scan invite QR"). Otherwise a signed-out start would land on it: when the
 * requested screen is not allowed the router opens the first allowed route,
 * and "scan" sorts before "sign-in".
 */
let inviteScan = false;
const gateListeners = new Set<() => void>();
export function openInviteScan(open: () => void) {
  inviteScan = true;
  gateListeners.forEach((l) => l());
  // Let the root stack add the screen before navigating to it.
  setTimeout(open, 0);
}
export const useInviteScanAllowed = () =>
  useSyncExternalStore((l) => (gateListeners.add(l), () => gateListeners.delete(l)), () => inviteScan, () => inviteScan);
