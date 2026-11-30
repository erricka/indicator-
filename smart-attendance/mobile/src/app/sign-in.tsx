import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/primitives';
import { TextField } from '@/components/ui/TextField';
import { config } from '@/config';
import { DEMO_EMPLOYEE_ID, DEMO_PASSWORD } from '@/lib/api/mock/seed';
import { describeError } from '@/lib/attendance/AttendanceProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import { contactHr } from '@/lib/support/contactHr';
import { colors, radius } from '@/theme';

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ login?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const submit = async (l = login, p = password) => {
    const next: typeof errors = {};
    if (l.trim().length < 3) next.login = 'Enter your employee ID or work email.';
    if (p.length === 0) next.password = 'Enter your password.';
    setErrors(next);
    if (next.login || next.password) return;
    setBusy(true);
    try {
      await signIn(l.trim(), p, remember);
    } catch (err) {
      setErrors({ form: describeError(err) });
      setBusy(false);
    }
  };

  const signInWithDemo = () => {
    setLogin(DEMO_EMPLOYEE_ID);
    setPassword(DEMO_PASSWORD);
    submit(DEMO_EMPLOYEE_ID, DEMO_PASSWORD);
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.rings} pointerEvents="none">
        <View style={[styles.ring, { width: 280, height: 280, borderRadius: 140, top: -58, right: -136 }]} />
        <View style={[styles.ring, { width: 172, height: 172, borderRadius: 86, top: -4, right: -82 }]} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.hero, { paddingTop: insets.top + 84 }]}>
            <View style={styles.brand}>
              <View style={styles.logo}>
                <Ionicons name="stopwatch-outline" size={24} color="#fff" />
              </View>
              <AppText variant="title" weight="extrabold" color="#fff" style={{ fontSize: 18.5 }}>
                {config.brandName}
              </AppText>
            </View>
            <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} style={{ marginTop: 46, fontSize: 15 }}>
              Track your time, simply
            </AppText>
            <AppText variant="display" color="#fff" style={{ fontSize: 31, lineHeight: 39 }}>
              Welcome back!
            </AppText>
          </View>

          <View style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]}>
            <AppText variant="heading" style={{ marginBottom: 2, fontSize: 20 }}>
              Sign in to your account
            </AppText>

            {errors.form ? (
              <View style={styles.formError} accessibilityRole="alert">
                <Ionicons name="alert-circle" size={20} color={colors.red} />
                <AppText variant="label" weight="medium" color={colors.red} style={{ flex: 1 }}>
                  {errors.form}
                </AppText>
              </View>
            ) : null}

            <TextField
              label="Employee ID or email"
              icon="person-outline"
              value={login}
              onChangeText={setLogin}
              placeholder="e.g. KH-0241"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              error={errors.login}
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

            <View style={styles.optionsRow}>
              <Pressable
                onPress={() => setRemember((r) => !r)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: remember }}
                hitSlop={8}
                style={styles.remember}>
                <View style={[styles.checkbox, remember && styles.checkboxOn]}>
                  {remember ? <Ionicons name="checkmark" size={15} color="#fff" /> : null}
                </View>
                <AppText variant="body" weight="semibold" color="#3F4048">
                  Remember me
                </AppText>
              </Pressable>
              <Pressable
                onPress={() =>
                  contactHr('Reset password', 'Passwords are reset by HR. Send them your employee ID and they will help.')
                }
                accessibilityRole="link"
                hitSlop={8}>
                <AppText variant="body" weight="bold" color={colors.accent}>
                  Forgot password?
                </AppText>
              </Pressable>
            </View>

            <Button title="Sign in" iconRight="arrow-forward" onPress={() => submit()} loading={busy} style={{ marginTop: 8 }} />

            <View style={{ flex: 1, minHeight: 32 }} />

            {config.demoMode ? (
              <Pressable onPress={signInWithDemo} disabled={busy} accessibilityRole="button" style={styles.demo}>
                <Ionicons name="sparkles-outline" size={16} color={colors.primary} />
                <AppText variant="caption" weight="semibold" muted>
                  Demo: {DEMO_EMPLOYEE_ID} · {DEMO_PASSWORD}
                </AppText>
                <AppText variant="caption" weight="bold" color={colors.primary}>
                  Use demo
                </AppText>
              </Pressable>
            ) : null}

            <View style={styles.footer}>
              <AppText variant="body" weight="regular" muted>
                Trouble signing in?{' '}
              </AppText>
              <Pressable
                onPress={() => contactHr('Sign-in help', 'HR can unlock your account or confirm your employee ID.')}
                accessibilityRole="link"
                hitSlop={8}>
                <AppText variant="body" weight="bold" color={colors.primary}>
                  Contact HR
                </AppText>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink, overflow: 'hidden' },
  rings: { ...StyleSheet.absoluteFill },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  hero: { paddingHorizontal: 22, paddingBottom: 80 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: {
    width: 47,
    height: 47,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    flexGrow: 1,
    marginHorizontal: 8,
    backgroundColor: colors.sheet,
    borderTopLeftRadius: radius.sheet + 4,
    borderTopRightRadius: radius.sheet + 4,
    paddingHorizontal: 14,
    paddingTop: 26,
    gap: 16,
  },
  formError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.redSoft,
    padding: 14,
    borderRadius: radius.inner,
  },
  optionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.textSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  demo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
  },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
});
