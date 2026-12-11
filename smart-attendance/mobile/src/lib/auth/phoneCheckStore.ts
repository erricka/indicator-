import type { PhoneCheck, PhoneNumberStep } from '@/lib/api/client';

/**
 * The sign-in waiting for the phone number and then the texted code, kept in memory
 * only (never in a URL). `phone_hint` is set once the code was sent.
 */
type Pending = PhoneNumberStep & Partial<Omit<PhoneCheck, 'challenge' | 'message' | 'expires_in'>> & { company: string };

let pending: Pending | null = null;

export const phoneCheckStore = {
  set: (next: Pending) => {
    pending = next;
  },
  get: () => pending,
  update: (next: Partial<PhoneCheck>) => {
    if (pending) pending = { ...pending, ...next };
  },
  clear: () => {
    pending = null;
  },
};
