import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Button } from '@/components/ui/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

export default function UnlockScreen() {
  const insets = useSafeAreaInsets();
  const { user, biometric, unlock, signOut } = useAuth();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const prompted = useRef(false);

  const tryUnlock = async () => {
    setBusy(true);
    const ok = await unlock();
    setBusy(false);
    setFailed(!ok);
  };

  // Show the system prompt straight away, once.
  useEffect(() => {
    if (prompted.current) return;
    prompted.current = true;
    tryUnlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstName = user?.name.split(' ')[0] ?? 'there';
  const icon = biometric.kind === 'face' ? 'scan-outline' : 'finger-print';

  return (
    <View style={[styles.root, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 28 }]}>
      <StatusBar style="dark" />
      <View style={styles.center}>
        <Avatar name={user?.name ?? '?'} size={96} src={user?.avatar_url} />
        <AppText variant="body" weight="regular" color={colors.textMuted} style={{ marginTop: 24 }}>
          {tr('Session locked')}
        </AppText>
        <AppText variant="display">
          Hi, {firstName}
        </AppText>
        <Pressable
          onPress={tryUnlock}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={tr('Unlock with {method}', { method: biometric.label })}
          style={({ pressed }) => [styles.bioButton, pressed && { opacity: 0.8 }]}>
          <Ionicons name={icon} size={40} color="#fff" />
        </Pressable>
        <AppText variant="label" weight="medium" color={failed ? colors.red : colors.textMuted}>
          {failed ? tr("{method} didn't match. Try again.", { method: biometric.label }) : tr('Unlock with {method}', { method: biometric.label })}
        </AppText>
      </View>
      <View style={{ gap: 12, paddingHorizontal: 22 }}>
        <Button title={tr('Use {method}', { method: biometric.label })} variant="primary" icon={icon} onPress={tryUnlock} loading={busy} />
        <Pressable onPress={signOut} accessibilityRole="button" style={{ alignItems: 'center', padding: 12 }}>
          <AppText variant="label" weight="semibold" color={colors.primary}>
            {tr('Sign in with password instead')}
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas, justifyContent: 'space-between' },
  center: { alignItems: 'center', gap: 4, paddingHorizontal: 24 },
  bioButton: {
    marginTop: 40,
    marginBottom: 14,
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
