import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius } from '@/theme';

import { AppText } from './AppText';
import type { IconName } from './primitives';

export type SheetOption = {
  label: string;
  icon?: IconName;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

/** Small bottom sheet with a list of choices (filter, sort, more…). */
export function OptionsSheet({
  visible,
  title,
  options,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: SheetOption[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} accessibilityViewIsModal>
        <View style={styles.handle} />
        <AppText variant="heading" style={{ marginBottom: 6 }}>
          {title}
        </AppText>
        {options.map((o) => (
          <Pressable
            key={o.label}
            disabled={o.disabled}
            onPress={() => {
              onClose();
              o.onPress();
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: !!o.selected, disabled: !!o.disabled }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.field }, o.disabled && { opacity: 0.4 }]}>
            {o.icon ? <Ionicons name={o.icon} size={21} color={colors.primary} /> : null}
            <AppText variant="body" weight="semibold" style={{ flex: 1, fontSize: 16 }}>
              {o.label}
            </AppText>
            {o.selected ? <Ionicons name="checkmark-circle" size={22} color={colors.primary} /> : null}
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(14,15,19,0.45)' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 2,
  },
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 8, borderRadius: radius.inner },
});
