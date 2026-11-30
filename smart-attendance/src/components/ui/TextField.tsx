import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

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
      <AppText variant="label" weight="semibold">
        {label}
      </AppText>
      <View style={[styles.field, focused && styles.focused, !!error && styles.invalid]}>
        <Ionicons name={icon} size={19} color={focused ? colors.primary : colors.textMuted} />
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
          style={[styles.input, style]}
        />
        {secure ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="caption" color={colors.red}>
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
    gap: 12,
    height: 56,
    paddingHorizontal: 18,
    borderRadius: radius.inner + 2,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.card,
  },
  focused: { borderColor: colors.primary },
  invalid: { borderColor: colors.red },
  input: { flex: 1, height: '100%', fontFamily: font.medium, fontSize: 15.5, color: colors.text },
});
