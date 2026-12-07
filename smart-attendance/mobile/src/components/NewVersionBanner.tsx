import Ionicons from '@expo/vector-icons/Ionicons';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { TONE } from '@/components/ui/kit';
import { useNewInstall } from '@/lib/appUpdates';
import { tr } from '@/lib/i18n';

/** "A new version of the app is out": shown when this install can no longer update itself. */
export function NewVersionBanner() {
  const url = useNewInstall();
  if (!url) return null;
  return (
    <Pressable onPress={() => void Linking.openURL(url)} style={styles.box} accessibilityRole="link">
      <Ionicons name="download-outline" size={20} color={TONE.blue.fg} />
      <View style={{ flex: 1 }}>
        <AppText weight="semibold" color={TONE.blue.fg}>{tr('A new version of the app is available')}</AppText>
        <AppText variant="caption" color={TONE.blue.fg}>{tr('Tap to download and install it.')}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={TONE.blue.fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: TONE.blue.bg, marginBottom: 12 },
});
