import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Field, Input } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';
import { goBack } from '@/lib/nav';

type Sent = { message: string; demo_code?: string };

/**
 * "Forgot password": a code is emailed to the address on the account; without one,
 * HR is asked to reset the password. The answer reads the same either way.
 */
export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ company?: string; username?: string }>();
  const insets = useSafeAreaInsets();
  const [company, setCompany] = useState(params.company ?? '');
  const [username, setUsername] = useState(params.username ?? '');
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
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const body = () => ({ company: company.trim().toLowerCase(), username: username.trim() });
  const ask = () => run(async () => {
    setSent(await api<Sent>('/auth/password/forgot', { method: 'POST', body: body() }));
    setWait(60);
  });
  const reset = () => run(async () => {
    if (password !== confirm) throw new Error(tr('The two passwords do not match.'));
    await api('/auth/password/reset', { method: 'POST', body: { ...body(), code: code.trim(), password, password_confirmation: confirm } });
    router.replace({ pathname: '/sign-in', params: { reset: '1', username: username.trim() } });
  });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={() => goBack('/sign-in')} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 }} accessibilityRole="button">
        <Ionicons name="chevron-back" size={20} color={colors.textSubtle} />
        <AppText variant="label" muted weight="semibold">{tr('Back to sign in')}</AppText>
      </Pressable>
      <AppText variant="display" style={{ marginTop: 16 }}>{tr('Reset your password')}</AppText>

      {!sent ? (
        <View style={{ gap: 16, marginTop: 16 }}>
          <AppText muted>{tr('We will email a code to the address on your account. If your account has no email, HR is asked to reset your password.')}</AppText>
          <Field label={tr('Company code')}>
            <Input icon="business-outline" value={company} onChangeText={setCompany} placeholder={tr('e.g. angkor')} autoCapitalize="none" autoCorrect={false} />
          </Field>
          <Field label={tr('Employee ID or email')}>
            <Input icon="person-outline" value={username} onChangeText={setUsername} placeholder="KH-0241" autoCapitalize="characters" autoCorrect={false} textContentType="username" />
          </Field>
          {error && <Banner text={error} />}
          <Button title={tr('Send code')} onPress={ask} loading={busy} disabled={!company.trim() || !username.trim()} />
        </View>
      ) : (
        <View style={{ gap: 16, marginTop: 16 }}>
          <Banner tone="blue" icon="mail-outline" text={sent.demo_code ? `${sent.message}\n${tr('Demo: your code is {code}', { code: sent.demo_code })}` : sent.message} />
          <Field label={tr('Code from the email')}>
            <Input icon="key-outline" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="123456" keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" />
          </Field>
          <Field label={tr('New password')} hint={tr('At least 8 characters.')}>
            <Input icon="lock-closed-outline" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" />
          </Field>
          <Field label={tr('Repeat the new password')}>
            <Input icon="lock-closed-outline" value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" onSubmitEditing={reset} returnKeyType="go" />
          </Field>
          {error && <Banner text={error} />}
          <Button title={tr('Set new password')} onPress={reset} loading={busy} disabled={code.length !== 6 || password.length < 8} />
          <Pressable onPress={ask} disabled={wait > 0 || busy} style={{ alignSelf: 'center', padding: 8 }} accessibilityRole="button">
            <AppText variant="label" weight="semibold" color={wait > 0 ? colors.textSubtle : colors.primary}>
              {wait > 0 ? tr('Send a new code in {s}s', { s: wait }) : tr('Send a new code')}
            </AppText>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}
