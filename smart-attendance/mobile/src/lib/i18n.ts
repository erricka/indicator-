import { useSyncExternalStore } from 'react';

import { secureStorage } from '@/lib/storage/secureStorage';

import { km } from './locales/km';

/**
 * Tiny i18n for the staff app: `tr('English text', { n: 3 })` returns Khmer
 * when it is selected. The root layout re-mounts the screens when the
 * language changes, so everything re-renders in the new language.
 */
export type Lang = 'en' | 'km';
const KEY = 'khatt.lang';
let current: Lang = 'en';
let chosen = false;
const listeners = new Set<() => void>();

export const getLang = () => current;
/** Monday-first weekday initials for calendars. */
export const WEEK_INITIALS = () => (current === 'km' ? ['ច', 'អ', 'ពុ', 'ព្រ', 'សុ', 'ស', 'អា'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
export const locale = () => (current === 'km' ? 'km-KH' : 'en-GB');
const getLangValue = () => current;

const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const KM_DAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
let kmIntl: boolean | null = null;

/**
 * Dates in the current language. Some engines ship without Khmer date names,
 * so Khmer falls back to built-in month and weekday names.
 */
export function formatDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  if (getLangValue() !== 'km') return d.toLocaleDateString('en-GB', opts);
  kmIntl ??= Intl.DateTimeFormat.supportedLocalesOf(['km']).length > 0;
  if (kmIntl) return d.toLocaleDateString('km-KH', opts);
  const parts: string[] = [];
  if (opts.weekday) parts.push(opts.weekday === 'long' ? `ថ្ងៃ${KM_DAYS[d.getDay()]}` : KM_DAYS[d.getDay()]);
  if (opts.day) parts.push(String(opts.day === '2-digit' ? String(d.getDate()).padStart(2, '0') : d.getDate()));
  if (opts.month) parts.push(KM_MONTHS[d.getMonth()]);
  if (opts.year) parts.push(String(d.getFullYear()));
  return parts.join(' ');
}


export function tr(text: string, vars?: Record<string, string | number>): string {
  let out = current === 'km' ? (km[text] ?? text) : text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
  return out;
}

export async function loadLang() {
  const saved = await secureStorage.get(KEY).catch(() => null);
  if (saved === 'km' || saved === 'en') {
    current = saved;
    chosen = true;
  }
  listeners.forEach((l) => l());
  return current;
}

/** Whether this device has a language chosen; if not, the account's language is used. */
export const hasChosenLang = () => chosen;

export function setLang(next: Lang) {
  chosen = true;
  if (next === current) return;
  current = next;
  secureStorage.set(KEY, next).catch(() => undefined);
  listeners.forEach((l) => l());
}

export function useLang() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
}
