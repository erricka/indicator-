import { ArrowLeft, Building2, KeyRound, Lock, MailCheck, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';

type Sent = { message: string; demo_code?: string };

/**
 * "Forgot password" for company accounts: ask for a code (emailed, or HR is told when
 * the account has no email), then set a new password with it.
 */
export function ForgotPassword({ company: initialCompany, username: initialUser, onDone, onBack }: {
  company: string; username: string; onDone: (username: string) => void; onBack: () => void;
}) {
  const [company, setCompany] = useState(initialCompany);
  const [username, setUsername] = useState(initialUser);
  const [sent, setSent] = useState<Sent | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tr('Could not reach the server. Check your connection.'));
    } finally {
      setBusy(false);
    }
  };
  const ask = () => run(async () => {
    const r = await api<Sent>('/auth/password/forgot', { method: 'POST', body: { company: company.trim().toLowerCase(), username: username.trim() } });
    setSent(r);
    setWait(60);
  });
  const reset = () => run(async () => {
    if (password !== confirm) throw new ApiError(422, 'PASSWORD_MISMATCH', tr('The two passwords do not match.'));
    await api('/auth/password/reset', { method: 'POST', body: { company: company.trim().toLowerCase(), username: username.trim(), code: code.trim(), password, password_confirmation: confirm } });
    onDone(username.trim());
  });

  return (
    <div className="mt-6">
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {tr('Back to sign in')}
      </button>
      <h2 className="text-xl font-semibold text-ink">{tr('Reset your password')}</h2>
      {!sent ? (
        <form onSubmit={(e) => (e.preventDefault(), ask())} className="mt-4 space-y-4">
          <p className="text-sm text-muted">{tr('We will email a code to the address on your account. If your account has no email, HR is asked to reset your password.')}</p>
          <Field label={tr('Company code')}>
            <Input icon={<Building2 className="size-4" />} value={company} onChange={(e) => setCompany(e.target.value)} placeholder={tr('company-code')} autoCapitalize="none" required />
          </Field>
          <Field label={tr('Employee ID or email')}>
            <Input icon={<UserRound className="size-4" />} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
          </Field>
          {error && <ErrorBox text={error} />}
          <Button variant="primary" size="lg" type="submit" loading={busy} className="w-full">{tr('Send code')}</Button>
        </form>
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), reset())} className="mt-4 space-y-4">
          <div className="flex gap-3 rounded-xl border border-line bg-subtle px-3.5 py-3 text-sm text-ink-2">
            <MailCheck className="mt-0.5 size-4 shrink-0 text-brand-500" />
            <div>
              {sent.message}
              {sent.demo_code && <div className="mt-1 font-semibold text-ink">{tr('Demo: your code is {code}', { code: sent.demo_code })}</div>}
            </div>
          </div>
          <Field label={tr('Code from the email')}>
            <Input icon={<KeyRound className="size-4" />} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required />
          </Field>
          <Field label={tr('New password')} hint={tr('At least 8 characters.')}>
            <Input icon={<Lock className="size-4" />} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
          </Field>
          <Field label={tr('Repeat the new password')}>
            <Input icon={<Lock className="size-4" />} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={8} required />
          </Field>
          {error && <ErrorBox text={error} />}
          <Button variant="primary" size="lg" type="submit" loading={busy} disabled={code.length !== 6} className="w-full">{tr('Set new password')}</Button>
          <button type="button" disabled={wait > 0 || busy} onClick={ask} className="w-full text-center text-[13px] font-semibold text-brand-600 disabled:text-muted">
            {wait > 0 ? tr('Send a new code in {s}s', { s: wait }) : tr('Send a new code')}
          </button>
        </form>
      )}
    </div>
  );
}

function ErrorBox({ text }: { text: string }) {
  return <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{text}</div>;
}
