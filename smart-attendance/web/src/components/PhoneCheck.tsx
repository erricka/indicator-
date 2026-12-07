import { ArrowLeft, MessageSquareText, Phone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { ApiError, confirmPhoneNumber, resendPhoneCode, type PhoneCodeSent } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** Errors after which this sign-in cannot go on: start again with the password. */
const FINAL = ['INVALID_CHALLENGE', 'TOO_MANY_CODES'];

type OtpCredential = Credential & { code?: string };

/**
 * Chrome on Android reads the sign-in text for this website by itself (the text ends
 * with "@<this site> #<code>"). Resolves null where it is not supported.
 */
async function waitForWebOtp(signal: AbortSignal): Promise<string | null> {
  if (!('OTPCredential' in window)) return null;
  try {
    const credential = (await navigator.credentials.get({ otp: { transport: ['sms'] }, signal } as CredentialRequestOptions)) as OtpCredential | null;
    return credential?.code ?? null;
  } catch {
    return null;
  }
}

/**
 * After the password: the phone number on the person's profile (a wrong one is
 * refused), then the code texted to it. Phones offer the code from Messages
 * (one-time-code autofill) and Chrome on Android reads it by itself; it can also be typed.
 */
export function PhoneCheck({ challenge, onCode, onRestart }: { challenge: string; onCode: (code: string) => Promise<void>; onRestart: () => void }) {
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<PhoneCodeSent | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [wait, setWait] = useState(0);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const fail = (e: unknown) => {
    if (e instanceof ApiError && FINAL.includes(e.code)) setExpired(true);
    setError(e instanceof ApiError ? e.message : tr('Could not reach the server. Check your connection.'));
  };

  const finish = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await onCode(value);
    } catch (e) {
      setCode('');
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!sent) return;
    codeInput.current?.focus();
    const abort = new AbortController();
    waitForWebOtp(abort.signal).then((found) => found && void finish(found));
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per code sent
  }, [sent?.challenge, sent?.phone_hint]);

  const sendNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await confirmPhoneNumber(challenge, phone.trim());
      setSent(next);
      setWait(next.resend_in);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const next = await resendPhoneCode(challenge);
      setSent(next);
      setWait(next.resend_in);
    } catch (err) {
      fail(err);
    }
  };

  const length = sent?.code_length ?? 6;
  const onCodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, length);
    setCode(digits);
    if (digits.length === length) void finish(digits);
  };

  return (
    <div className="mt-8 space-y-4">
      <button type="button" onClick={onRestart} className="flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {tr('Back to sign in')}
      </button>
      {!sent ? (
        <form onSubmit={sendNumber} className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">{tr('Your phone number')}</h2>
            <p className="mt-1 text-sm text-muted">{tr('Enter the phone number registered to your account. We will text a code to it to finish signing in.')}</p>
          </div>
          <Field label={tr('Phone number')}>
            <Input icon={<Phone className="size-4" />} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="012 345 678" required autoFocus disabled={expired} />
          </Field>
          {error && <ErrorBox text={error} />}
          {expired ? (
            <Button variant="primary" size="lg" type="button" onClick={onRestart} className="w-full">{tr('Sign in again')}</Button>
          ) : (
            <Button variant="primary" size="lg" type="submit" loading={busy} className="w-full">{tr('Send the code')}</Button>
          )}
        </form>
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), code.length === length && void finish(code))} className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">{tr('Enter the code')}</h2>
            <p className="mt-1 text-sm text-muted">{tr('We sent a text with a code to {phone}. It expires in 10 minutes.', { phone: sent.phone_hint })}</p>
          </div>
          <Field label={tr('Code from the text')} hint={tr('On a phone, tap the code shown above the keyboard to fill it in.')}>
            <Input ref={codeInput} icon={<MessageSquareText className="size-4" />} value={code} onChange={(e) => onCodeChange(e.target.value)}
              inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={length} placeholder={'•'.repeat(length)} className="tracking-[0.4em]" disabled={busy || expired} />
          </Field>
          {error && <ErrorBox text={error} />}
          {expired ? (
            <Button variant="primary" size="lg" type="button" onClick={onRestart} className="w-full">{tr('Sign in again')}</Button>
          ) : (
            <>
              <Button variant="primary" size="lg" type="submit" loading={busy} disabled={code.length !== length} className="w-full">{tr('Sign in')}</Button>
              <button type="button" onClick={resend} disabled={wait > 0} className="block w-full text-center text-[13px] font-semibold text-brand-600 disabled:text-muted">
                {wait > 0 ? tr('Send a new code in {s}s', { s: wait }) : tr('Send a new code')}
              </button>
            </>
          )}
        </form>
      )}
      <p className="text-center text-[13px] text-muted">{tr('Wrong number, or a new number? Ask HR to update your profile.')}</p>
    </div>
  );
}

function ErrorBox({ text }: { text: string }) {
  return <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{text}</div>;
}
