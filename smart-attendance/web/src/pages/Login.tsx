import { Building2, CheckCircle2, Eye, EyeOff, Lock, MapPin, ShieldCheck, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ForgotPassword } from '@/components/ForgotPassword';
import { PhoneCheck } from '@/components/PhoneCheck';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { Avatar, Button, Chip, Field, Input } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { tr } from '@/lib/i18n';

/** Where the platform owner signs in. Company staff use /login, which has no owner option. */
export const PORTAL_PATH = '/portal-khc';

export function LoginPage({ portal = false }: { portal?: boolean }) {
  const { login, finishWithCode, me } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode: 'company' | 'platform' = portal ? 'platform' : 'company';
  // A link from the platform owner (…/login?company=acme) fills in the company code.
  const [company, setCompany] = useState(() => params.get('company') ?? localStorage.getItem('khatt.lastCompany') ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Set once the password is accepted and the phone number must be confirmed. */
  const [challenge, setChallenge] = useState<string | null>(null);

  if (me) return <Navigate to={me.type === 'super_admin' ? '/platform' : '/'} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(mode === 'company' ? company.trim().toLowerCase() : null, username.trim(), password);
      if (mode === 'company') localStorage.setItem('khatt.lastCompany', company.trim().toLowerCase());
      navigate(mode === 'platform' ? '/platform' : '/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'phone_number_required') {
        localStorage.setItem('khatt.lastCompany', company.trim().toLowerCase());
        setChallenge(String(err.data.challenge));
        return;
      }
      setError(err instanceof ApiError ? err.message : tr('Could not reach the server. Check your connection.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(460px,1fr)_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center justify-between gap-4">
          <Logo subtitle={tr('Atten · HR Admin')} />
          <LanguageSwitch />
        </div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-12">
          {portal && <Chip tone="blue" icon={<ShieldCheck className="size-3.5" />} className="mb-4 self-start">{tr('Platform owner')}</Chip>}
          <h1 className="text-[32px] leading-tight font-bold tracking-[-0.02em] text-ink">{portal ? tr('Platform portal') : tr('Welcome back')}</h1>
          <p className="mt-2 text-[15px] text-muted">{portal ? tr('Sign in to manage companies, subscriptions and monitoring.') : tr('Sign in to manage attendance, leave and your team.')}</p>

          {challenge ? (
            <PhoneCheck
              challenge={challenge}
              onRestart={() => (setChallenge(null), setPassword(''), setError(null))}
              onCode={async (code) => {
                await finishWithCode(company.trim().toLowerCase(), challenge, code);
                navigate('/', { replace: true });
              }}
            />
          ) : forgot ? (
            <ForgotPassword
              company={company}
              username={username}
              onBack={() => setForgot(false)}
              onDone={(user) => { setForgot(false); setUsername(user); setPassword(''); setError(null); setNotice(tr('Password changed. Sign in with your new password.')); }}
            />
          ) : (<>
          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === 'company' && (
              <Field label={tr('Company code')} hint={tr('The short code your provider gave you, e.g. angkor.')}>
                <Input icon={<Building2 className="size-4" />} value={company} onChange={(e) => setCompany(e.target.value)} placeholder={tr('company-code')} autoCapitalize="none" required />
              </Field>
            )}
            <Field label={mode === 'company' ? tr('Employee ID or email') : tr('Email')}>
              <Input icon={<UserRound className="size-4" />} value={username} onChange={(e) => setUsername(e.target.value)} placeholder={mode === 'company' ? 'ADMIN1' : 'you@company.com'} autoComplete="username" required />
            </Field>
            <Field label={tr('Password')}>
              <div className="relative">
                <Input icon={<Lock className="size-4" />} type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-3 -translate-y-1/2 text-muted" aria-label={show ? tr('Hide password') : tr('Show password')}>
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            {mode === 'company' && (
              <div className="-mt-2 flex justify-end">
                <button type="button" onClick={() => (setForgot(true), setError(null), setNotice(null))} className="text-[13px] font-semibold text-brand-600 hover:underline">{tr('Forgot password?')}</button>
              </div>
            )}
            {notice && !error && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{notice}</div>}
            {error && <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</div>}
            <Button variant="primary" size="lg" type="submit" loading={busy} className="w-full">
              {tr('Sign in')}
            </Button>
          </form>
          {import.meta.env.VITE_DEMO === '1' && (
            <div className="mt-6 rounded-2xl border border-line bg-subtle p-4">
              <div className="text-[13px] font-semibold text-ink">{tr('Demo accounts · password demo1234')}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(portal ? [['', 'owner@khcolo.app', tr('Platform owner')]] as const : [['demo', 'ADMIN1', tr('HR admin')], ['demo', 'KH-0242', tr('Supervisor')]] as const).map(([co, user, label]) => (
                  <button key={label} type="button" onClick={() => (setCompany(co), setUsername(user), setPassword('demo1234'), setError(null))} className="h-8 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink-2 hover:border-brand-500 hover:text-brand-600">
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-6 text-center text-[13px] text-muted">{tr('Staff check in with the KHCOLO Atten mobile app.')}</p>
          </>)}
        </div>
        <div className="text-xs text-muted">© {new Date().getFullYear()} KHCOLO · Secure sign-in (OAuth2 · JWT)</div>
      </div>

      <div className="relative hidden overflow-hidden bg-[#1438A8] lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_10%,#3f74ff_0%,#1d4ed8_45%,#172a7a_100%)]" />
        <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:56px_56px]" />
        <div className="relative flex h-full flex-col justify-center px-14 py-16 xl:px-20">
          <div className="max-w-[520px]">
            <Chip tone="blue" className="border-white/25 bg-white/10 text-white">{tr('Multi-company · Multi-branch')}</Chip>
            <h2 className="mt-5 text-[40px] leading-[1.1] font-bold tracking-[-0.02em] text-white">{tr('Attendance that runs itself.')}</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-white/75">{tr('GPS check-in, shifts, leave and approvals — with reports that skip weekends and public holidays automatically.')}</p>
          </div>
          <div className="relative mt-12 max-w-[560px]">
            <div className="rounded-2xl border border-white/20 bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <div className="text-[15px] font-semibold text-[#16181d]">{tr("Today's attendance")}</div>
                <Chip tone="green" icon={<CheckCircle2 className="size-3.5" />}>{tr('Live')}</Chip>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-3">
                {[[tr('Present'), '42', '#10b981'], [tr('Late'), '3', '#f59e0b'], [tr('On leave'), '4', '#8b5cf6'], [tr('Absent'), '1', '#ef4444']].map(([l, v, c]) => (
                  <div key={l} className="rounded-xl border border-[#eceef2] p-3">
                    <div className="text-xs text-[#6b7280]">{l}</div>
                    <div className="mt-1 text-2xl font-semibold" style={{ color: c }}>{v}</div>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2.5">
                {[[tr('Sokha Kim'), '07:56', tr('On time'), 'green'], [tr('Dara Chan'), '08:14', tr('Late 14m'), 'amber'], [tr('Bopha Keo'), '—', tr('Annual leave'), 'purple']].map(([n, t, s, tone]) => (
                  <div key={n} className="flex items-center gap-3 rounded-xl border border-[#eceef2] px-3 py-2.5">
                    <Avatar name={n} size={32} />
                    <div className="flex-1 text-sm font-medium text-[#16181d]">{n}</div>
                    <div className="text-sm text-[#6b7280] tabular-nums">{t}</div>
                    <Chip tone={tone as 'green'}>{s}</Chip>
                  </div>
                ))}
              </div>
            </div>
            <div className="absolute -right-6 -bottom-8 flex items-center gap-3 rounded-2xl border border-white/20 bg-white px-4 py-3 shadow-2xl">
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><MapPin className="size-5" /></span>
              <div>
                <div className="text-sm font-semibold text-[#16181d]">{tr('Checked in at Head Office')}</div>
                <div className="text-xs text-[#6b7280]">{tr('Inside the 150 m geofence · GPS ±6 m')}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
