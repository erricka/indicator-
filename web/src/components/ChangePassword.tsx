import { useState } from 'react';
import { api, auth, signIn } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorText, fieldError, useAction } from '@/lib/hooks';
import { Button, Field, Input, Modal } from './ui';
import { tr } from '@/lib/i18n';

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { me, refetch } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const save = useAction(
    async () => {
      await api('/me/password', { method: 'POST', body: { current_password: current, password: next, password_confirmation: confirm } });
      // Changing the password signs out every device, including this one: sign back in with the new password.
      const username = me?.type === 'tenant' ? me.user.employee_code : me?.user.email ?? '';
      await signIn(auth.get()?.company ?? null, username, next);
    },
    { success: tr('Password changed. Other devices have been signed out.'), onSuccess: () => (setCurrent(''), setNext(''), setConfirm(''), refetch(), onDone?.()) },
  );
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save.mutate(undefined))}>
      <Field label={tr('Current password')} error={fieldError(save.error, 'current_password') ?? (save.error && !fieldError(save.error, 'password') ? errorText(save.error) : undefined)}>
        <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </Field>
      <Field label={tr('New password')} hint={tr('At least 8 characters.')} error={fieldError(save.error, 'password')}>
        <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} />
      </Field>
      <Field label={tr('Confirm new password')} error={confirm && confirm !== next ? tr('Passwords do not match.') : undefined}>
        <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </Field>
      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={save.isPending} disabled={!current || next.length < 8 || next !== confirm}>
          {tr('Update password')}
        </Button>
      </div>
    </form>
  );
}

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={tr('Change password')} description={tr("You'll stay signed in here; other devices are signed out.")}>
      <ChangePasswordForm onDone={onClose} />
    </Modal>
  );
}
