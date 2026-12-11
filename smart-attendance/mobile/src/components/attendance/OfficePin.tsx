import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { colors } from '@/theme';

export const OFFICE_PIN_RED = '#E5322D';
/** Height of the pin from the top of the label to the pin's tip, for anchoring it on its point. */
export const OFFICE_PIN_HEIGHT = 84;

/** The work site's map pin: a large red pin with the site's name above it, its tip on the spot. */
export function OfficePin({ name }: { name: string }) {
  return (
    <View style={styles.root} pointerEvents="none" accessibilityLabel={name}>
      <View style={styles.label}>
        <Ionicons name="business" size={12} color="#fff" />
        <AppText variant="caption" weight="semibold" color="#fff" numberOfLines={1} style={{ maxWidth: 170 }}>{name}</AppText>
      </View>
      <View style={styles.pin}>
        <Ionicons name="location-sharp" size={48} color={OFFICE_PIN_RED} />
        <View style={styles.dot} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', height: OFFICE_PIN_HEIGHT, justifyContent: 'flex-end' },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.ink,
    marginBottom: 2,
    borderWidth: 2,
    borderColor: '#fff',
  },
  pin: { width: 48, height: 48, alignItems: 'center', justifyContent: 'flex-end' },
  dot: { position: 'absolute', top: 12, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff' },
});
