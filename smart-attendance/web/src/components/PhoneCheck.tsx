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
 * (one-time-code autofill) and Chrome on Android reads it by itself. Typing it is
 * turned off: the code must be pasted from the text or filled in by the phone.
 */
/** The code in pasted text: the text itself, or a run of exactly `length` digits in a copied message. */
function wholeCode(text: string, length: number): string | null {
  const digits = text.replace(/\D/g, '');
  if (digits.length === length) return digits;
  return text.match(new RegExp(`(?<!\\d)\\d{${length}}(?!\\d)`))?.[0] ?? null;
}

export function PhoneCheck({ challenge, onCode, onRestart }: { challenge: string; onCode: (code: string) => Promise<void>; onRestart: () => void }) {
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<PhoneCodeSent | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [wait, setWait] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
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
  const noTyping = tr('Typing the code is turned off. Paste it from the text message, or tap the code your phone suggests.');
  const accept = (whole: string | null) => {
    if (!whole) return setNotice(noTyping);
    setNotice(null);
    setCode(whole);
    void finish(whole);
  };
  // Paste and autofill put the whole code in at once; typing adds one digit at a time and is refused.
  const onCodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (digits.length < code.length) return setCode('');
    accept(code === '' && digits.length === length ? digits : null);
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
          <Field label={tr('Code from the text')} hint={tr('Paste the code from the text message. On a phone, you can also tap the code shown above the keyboard.')}>
            <Input ref={codeInput} icon={<MessageSquareText className="size-4" />} value={code} onChange={(e) => onCodeChange(e.target.value)}
              onPaste={(e) => (e.preventDefault(), accept(wholeCode(e.clipboardData.getData('text'), length)))}
              onDrop={(e) => e.preventDefault()}
              inputMode="numeric" autoComplete="one-time-code" placeholder={'•'.repeat(length)} className="tracking-[0.4em]" disabled={busy || expired} />
          </Field>
          {notice && !error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{notice}</p>}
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
