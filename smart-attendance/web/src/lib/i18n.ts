import { km } from './locales/km';

/**
 * Tiny i18n: `tr('English text', { n: 3 })` returns the Khmer translation when
 * Khmer is selected, or the English text. Switching language reloads the page
 * so module-level labels are rebuilt in the new language.
 */
export type Lang = 'en' | 'km';
const KEY = 'khatt.lang';

function read(): Lang {
  try {
    return localStorage.getItem(KEY) === 'km' ? 'km' : 'en';
  } catch {
    return 'en';
  }
}

export const lang: Lang = read();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export function tr(text: string, vars?: Record<string, string | number>): string {
  let out = lang === 'km' ? (km[text] ?? text) : text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
  return out;
}

/** BCP 47 locale for dates and numbers. */
export const locale = () => (lang === 'km' ? 'km-KH' : 'en-GB');
const getLangValue = () => lang;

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


export function setLang(next: Lang) {
  if (next === lang) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* ignore */
  }
  location.reload();
}
