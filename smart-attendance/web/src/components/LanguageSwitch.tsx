import { Languages } from 'lucide-react';
import { api } from '@/lib/api';
import { lang, setLang, type Lang } from '@/lib/i18n';
import { cx } from './ui';

/** EN / ខ្មែរ toggle. Signed-in users also get notifications in the chosen language. */
export function LanguageSwitch({ signedIn = false, className }: { signedIn?: boolean; className?: string }) {
  const choose = async (next: Lang) => {
    if (next === lang) return;
    if (signedIn) await api('/me', { method: 'PATCH', body: { language: next } }).catch(() => undefined);
    setLang(next);
  };
  return (
    <div className={cx('flex h-10 items-center gap-0.5 rounded-[10px] border border-line-strong bg-surface p-1 shadow-card', className)} role="group" aria-label="Language / ភាសា">
      <Languages className="mx-1.5 size-4 text-muted" aria-hidden />
      {(['en', 'km'] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => choose(l)}
          aria-pressed={lang === l}
          className={cx('h-7 rounded-md px-2.5 text-[13px] font-semibold transition', lang === l ? 'bg-brand-500 text-white' : 'text-muted hover:text-ink')}
        >
          {l === 'en' ? 'EN' : 'ខ្មែរ'}
        </button>
      ))}
    </div>
  );
}
