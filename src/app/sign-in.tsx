import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Button, Card, IconCircle } from '@/components/ui/primitives';
import { TextField } from '@/components/ui/TextField';
import { config } from '@/config';
import { DEMO_EMAIL, DEMO_PASSWORD } from '@/lib/api/mock/seed';
import { describeError } from '@/lib/attendance/AttendanceProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors, radius } from '@/theme';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const submit = async (e = email, p = password) => {
    const next: typeof errors = {};
    if (!EMAIL_RE.test(e.trim())) next.email = 'Enter a valid work email.';
    if (p.length === 0) next.password = 'Enter your password.';
    setErrors(next);
    if (next.email || next.password) return;
    setBusy(true);
    try {
      await signIn(e.trim(), p);
    } catch (err) {
      setErrors({ form: describeError(err) });
      setBusy(false);
    }
  };

  const signInWithDemo = () => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    submit(DEMO_EMAIL, DEMO_PASSWORD);
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <LinearGradient colors={[colors.ink, colors.ink, colors.navy]} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={[styles.hero, { paddingTop: insets.top + 28 }]}>
            <View style={styles.logo}>
              <Ionicons name="finger-print" size={30} color="#fff" />
            </View>
            <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} style={{ marginTop: 28 }}>
              Smart Attendance
            </AppText>
            <AppText variant="display" weight="semibold" color={colors.textOnDark}>
              Welcome back!
            </AppText>
            <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} style={{ marginTop: 6 }}>
              Sign in with your work account to check in.
            </AppText>
          </View>

          <View style={[styles.sheet, { paddingBottom: insets.bottom + 28 }]}>
            {errors.form ? (
              <View style={styles.formError} accessibilityRole="alert">
                <Ionicons name="alert-circle" size={20} color={colors.red} />
                <AppText variant="label" weight="medium" color={colors.red} style={{ flex: 1 }}>
                  {errors.form}
                </AppText>
              </View>
            ) : null}

            <TextField
              label="Work email"
              icon="mail-outline"
              value={email}
              onChangeText={setEmail}
              placeholder="name@company.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              error={errors.email}
              editable={!busy}
            />
            <TextField
              ref={passwordRef}
              label="Password"
              icon="lock-closed-outline"
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              secure
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => submit()}
              error={errors.password}
              editable={!busy}
            />

            <Button title="Sign in" onPress={() => submit()} loading={busy} style={{ marginTop: 6 }} />

            {config.demoMode ? (
              <Card style={styles.demo}>
                <IconCircle name="sparkles-outline" />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="label">Demo mode</AppText>
                  <AppText variant="caption" muted>
                    No backend configured. Data stays on this device.{'\n'}
                    {DEMO_EMAIL} · {DEMO_PASSWORD}
                  </AppText>
                </View>
                <Button title="Use" variant="primary" onPress={signInWithDemo} disabled={busy} style={styles.demoButton} />
              </Card>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  hero: { paddingHorizontal: 26, paddingBottom: 30 },
  logo: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    flexGrow: 1,
    marginHorizontal: 8,
    backgroundColor: colors.sheet,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    padding: 20,
    paddingTop: 28,
    gap: 18,
  },
  formError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.redSoft,
    padding: 14,
    borderRadius: radius.inner,
  },
  demo: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 4 },
  demoButton: { height: 40, paddingHorizontal: 18 },
});
