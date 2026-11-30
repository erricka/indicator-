import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Button } from '@/components/ui/primitives';
import { useAuth } from '@/lib/auth/AuthProvider';
import { colors } from '@/theme';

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
      <StatusBar style="light" />
      <LinearGradient colors={[colors.ink, colors.ink, colors.navy]} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.center}>
        <Avatar name={user?.name ?? '?'} size={96} ring />
        <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} style={{ marginTop: 24 }}>
          Session locked
        </AppText>
        <AppText variant="display" weight="semibold" color={colors.textOnDark}>
          Hi, {firstName}
        </AppText>
        <Pressable
          onPress={tryUnlock}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Unlock with ${biometric.label}`}
          style={({ pressed }) => [styles.bioButton, pressed && { opacity: 0.8 }]}>
          <Ionicons name={icon} size={40} color="#fff" />
        </Pressable>
        <AppText variant="label" weight="medium" color={failed ? colors.orange : colors.textOnDarkMuted}>
          {failed ? `${biometric.label} didn't match. Try again.` : `Unlock with ${biometric.label}`}
        </AppText>
      </View>
      <View style={{ gap: 12, paddingHorizontal: 22 }}>
        <Button title={`Use ${biometric.label}`} variant="primary" icon={icon} onPress={tryUnlock} loading={busy} />
        <Pressable onPress={signOut} accessibilityRole="button" style={{ alignItems: 'center', padding: 12 }}>
          <AppText variant="label" weight="semibold" color={colors.textOnDarkMuted}>
            Sign in with password instead
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink, justifyContent: 'space-between' },
  center: { alignItems: 'center', gap: 4, paddingHorizontal: 24 },
  bioButton: {
    marginTop: 40,
    marginBottom: 14,
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.overlayButton,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
