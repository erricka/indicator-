import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Field, Input, Screen } from '@/components/ui/kit';
import { api, sessionStore, signIn } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';

export default function PasswordScreen() {
  const { user } = useMe();
  const { reload } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/me/password', { method: 'POST', body: { current_password: current, password: next, password_confirmation: confirm } });
      // Every session is signed out on password change; sign this device back in.
      await signIn(sessionStore.get()?.company ?? '', user.employee_code, next);
      await reload();
      setDone(true);
      setTimeout(() => router.back(), 900);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Change Password" back footer={<Button title="Update password" onPress={submit} loading={busy} disabled={!current || next.length < 8 || next !== confirm} />}>
      <View style={{ gap: 16, marginTop: 4 }}>
        {user.must_change_password && <Banner tone="amber" icon="key-outline" text="You're using a temporary password from HR. Please choose your own." />}
        <Field label="Current password"><Input value={current} onChangeText={setCurrent} secureTextEntry textContentType="password" /></Field>
        <Field label="New password" hint="At least 8 characters."><Input value={next} onChangeText={setNext} secureTextEntry textContentType="newPassword" /></Field>
        <Field label="Confirm new password" error={confirm && confirm !== next ? 'Passwords do not match.' : null}><Input value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" /></Field>
        {error && <Banner text={error} />}
        {done && <Banner tone="green" icon="checkmark-circle" text="Password changed. Other devices were signed out." />}
      </View>
    </Screen>
  );
}
