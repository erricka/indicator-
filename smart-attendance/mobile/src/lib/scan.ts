import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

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
 * `khatt-invite:{company}:{employee_code}:{token}` from the sign-in QR code a
 * supervisor or HR shows, or the same inside its web link (`…/app/?invite=…`).
 * With the one-time token the app signs the person in straight away; older
 * codes without it only fill in the company and employee ID.
 */
export function parseInvite(value: string) {
  let code = value.trim();
  const link = /[?&]invite=([^&#]+)/.exec(code);
  if (link) {
    try {
      code = decodeURIComponent(link[1]);
    } catch {
      return null;
    }
  }
  const m = /^khatt-invite:([a-z0-9-]+):(.+?)(?::([0-9a-f]{32}))?$/.exec(code);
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

/**
 * A sign-in QR code scanned with the phone's own camera opens its link here, in
 * the browser version of the app. Read once at start-up and taken off the address.
 */
let linkInvite: string | null = null;
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  const value = new URLSearchParams(window.location.search).get('invite');
  if (value) {
    linkInvite = value;
    window.history.replaceState(null, '', window.location.pathname);
  }
}
export function takeLinkInvite() {
  const value = linkInvite;
  linkInvite = null;
  return value;
}
