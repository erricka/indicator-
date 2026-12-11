import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NewVersionBanner } from '@/components/NewVersionBanner';
import { AppText } from '@/components/ui/AppText';
import { LanguageToggle } from '@/components/LanguageToggle';
import { Banner, Button, Field, Input } from '@/components/ui/kit';
import { config } from '@/config';
import { ApiError, type PhoneNumberStep } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { phoneCheckStore } from '@/lib/auth/phoneCheckStore';
import { useAuth } from '@/lib/auth/AuthProvider';
import { openInviteScan, parseInvite, scanBus, takeLinkInvite } from '@/lib/scan';
import { secureStorage } from '@/lib/storage/secureStorage';
import { colors, radius } from '@/theme';
import { tr } from '@/lib/i18n';

const LAST_COMPANY = 'khatt.lastCompany';

export default function SignInScreen() {
  const { signIn, signInWithInvite } = useAuth();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ reset?: string; username?: string }>();
  const [company, setCompany] = useState('');
  const [username, setUsername] = useState(params.username ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Signed in, or on to the phone check: either way the company is remembered. */
  const attempt = async (companyCode: string, go: () => Promise<void>) => {
    const code = companyCode.trim().toLowerCase();
    setBusy(true);
    setError(null);
    try {
      await go();
      secureStorage.set(LAST_COMPANY, code).catch(() => undefined);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'phone_number_required') {
        // Next: the phone number on the profile, then the code texted to it.
        secureStorage.set(LAST_COMPANY, code).catch(() => undefined);
        phoneCheckStore.set({ ...(e.data as unknown as PhoneNumberStep), message: e.message, company: code });
        router.push('/verify-phone');
        return;
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    secureStorage.get(LAST_COMPANY).then((c) => c && setCompany(c)).catch(() => undefined);
  }, []);
  useEffect(() => {
    const applyInvite = (value: string) => {
      const invite = parseInvite(value);
      if (!invite) return setError(tr("That QR code isn't a KHCOLO Atten sign-in code."));
      setCompany(invite.company);
      setUsername(invite.employeeCode);
      setError(null);
      // The sign-in QR code from a supervisor or HR: signs the person in, nothing to type.
      const token = invite.token;
      if (token) void attempt(invite.company, () => signInWithInvite(invite.company, invite.employeeCode, token));
    };
    // Opened from the QR code's link with the phone's own camera.
    const fromLink = takeLinkInvite();
    if (fromLink) applyInvite(fromLink);
    return scanBus.listen(applyInvite);
  }, [signInWithInvite]);

  const submit = () => attempt(company, () => signIn(company, username, password));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={styles.logo}>
          <Ionicons name="finger-print" size={34} color="#fff" />
        </View>
        <LanguageToggle />
      </View>
      <View style={{ marginTop: 16 }}><NewVersionBanner /></View>
      <AppText variant="display" style={{ marginTop: 8 }}>{tr('Welcome back 👋')}</AppText>
      <AppText muted style={{ marginTop: 6 }}>{tr('Sign in to clock in, request leave and see your hours.')}</AppText>

      <Pressable onPress={() => openInviteScan(() => router.push({ pathname: '/scan', params: { purpose: 'invite' } }))} style={styles.scan}>
        <View style={styles.scanIcon}><Ionicons name="qr-code-outline" size={22} color={colors.primary} /></View>
        <View style={{ flex: 1 }}>
          <AppText weight="semibold">{tr('Scan sign-in QR')}</AppText>
          <AppText variant="caption" muted>{tr('Staff: ask your supervisor to show your QR code')}</AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
      </Pressable>

      <View style={{ gap: 16, marginTop: 24 }}>
        <AppText variant="label" muted weight="semibold">{tr('Supervisors and HR: sign in with your password')}</AppText>
        <Field label={tr('Company code')}>
          <Input icon="business-outline" value={company} onChangeText={setCompany} placeholder={tr('e.g. angkor')} autoCapitalize="none" autoCorrect={false} />
        </Field>
        <Field label={tr('Employee ID or email')}>
          <Input icon="person-outline" value={username} onChangeText={setUsername} placeholder="KH-0241" autoCapitalize="characters" autoCorrect={false} textContentType="username" />
        </Field>
        <Field label={tr('Password')}>
          <View>
            <Input icon="lock-closed-outline" value={password} onChangeText={setPassword} placeholder="••••••••" secureTextEntry={!show} textContentType="password" onSubmitEditing={submit} returnKeyType="go" />
            <Pressable onPress={() => setShow((s) => !s)} style={styles.eye} hitSlop={10} accessibilityLabel={show ? tr('Hide password') : tr('Show password')}>
              <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textSubtle} />
            </Pressable>
          </View>
        </Field>
        <Pressable onPress={() => router.push({ pathname: '/forgot-password', params: { company, username } })} style={{ alignSelf: 'flex-end', marginTop: -6 }} hitSlop={8} accessibilityRole="link">
          <AppText variant="label" color={colors.primary} weight="semibold">{tr('Forgot password?')}</AppText>
        </Pressable>
        {params.reset === '1' && !error && <Banner tone="green" icon="checkmark-circle" text={tr('Password changed. Sign in with your new password.')} />}
        {error && <Banner text={error} />}
        <Button title={tr('Sign In')} onPress={submit} loading={busy} disabled={!company || !username || !password} style={{ marginTop: 4 }} />
        <Pressable onPress={() => (setCompany(config.demoCompany), setUsername('KH-0242'), setPassword('demo1234'))} style={{ alignSelf: 'center', padding: 8 }}>
          <AppText variant="label" color={colors.primary} weight="semibold">{tr('Try the demo company')}</AppText>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  scan: { marginTop: 24, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  scanIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  eye: { position: 'absolute', right: 14, top: 15 },
});
