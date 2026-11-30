import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type Ref } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

import { colors, font, radius } from '@/theme';

import { AppText } from './AppText';
import type { IconName } from './primitives';

type Props = TextInputProps & {
  label: string;
  icon: IconName;
  error?: string | null;
  secure?: boolean;
  ref?: Ref<TextInputInstance>;
};

export function TextField({ label, icon, error, secure, style, ref, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="label" weight="semibold" color="#3F4048" style={{ fontSize: 14.5, paddingLeft: 4 }}>
        {label}
      </AppText>
      <View style={[styles.field, focused && styles.focused, !!error && styles.invalid]}>
        <Ionicons name={icon} size={22} color={colors.textMuted} />
        <TextInput
          ref={ref}
          {...input}
          accessibilityLabel={label}
          secureTextEntry={secure && hidden}
          placeholderTextColor={colors.textSubtle}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, secure && hidden && input.value ? styles.dots : null, style]}
        />
        {secure ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            style={({ pressed }) => [styles.eye, pressed && { opacity: 0.7 }]}>
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={22} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="caption" color={colors.red} style={{ paddingLeft: 4 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    height: 58,
    paddingLeft: 18,
    paddingRight: 7,
    borderRadius: radius.inner + 4,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.card,
  },
  focused: { borderColor: colors.primary },
  invalid: { borderColor: colors.red },
  // minWidth 0 lets the field shrink on web, where inputs have an intrinsic width.
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    fontFamily: font.medium,
    fontSize: 16,
    color: colors.text,
    // The field's own border shows focus; hide the browser's outline in the web preview.
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as object) : null),
  },
  dots: { letterSpacing: 3 },
  eye: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.sheet,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
