import type { PhoneCheck } from '@/lib/api/client';

/** The phone check waiting for its text, kept in memory only (never in a URL). */
let pending: (PhoneCheck & { company: string }) | null = null;

export const phoneCheckStore = {
  set: (next: PhoneCheck & { company: string }) => {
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
