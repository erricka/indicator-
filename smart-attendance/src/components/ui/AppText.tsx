import { StyleSheet, Text, type TextProps } from 'react-native';

import { colors, font, type FontWeight } from '@/theme';

type Variant = 'hero' | 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption' | 'clock';

const variants = StyleSheet.create({
  hero: { fontSize: 46, lineHeight: 52, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  display: { fontSize: 24.5, lineHeight: 32, letterSpacing: -0.4 },
  title: { fontSize: 24, lineHeight: 31, letterSpacing: -0.3 },
  heading: { fontSize: 19, lineHeight: 25, letterSpacing: -0.3 },
  body: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 14, lineHeight: 19 },
  caption: { fontSize: 12.5, lineHeight: 17 },
  clock: { fontSize: 24, lineHeight: 30, letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
});

const defaultWeight: Record<Variant, FontWeight> = {
  hero: 'extrabold',
  display: 'extrabold',
  title: 'bold',
  heading: 'bold',
  body: 'medium',
  label: 'semibold',
  caption: 'medium',
  clock: 'bold',
};

export type AppTextProps = TextProps & {
  variant?: Variant;
  weight?: FontWeight;
  color?: string;
  muted?: boolean;
};

/**
 * Text in the app's typeface. Android ignores `fontWeight` for custom fonts,
 * so each weight maps to its own Manrope family.
 */
export function AppText({ variant = 'body', weight, color, muted, style, ...rest }: AppTextProps) {
  return (
    <Text
      {...rest}
      style={[
        variants[variant],
        { fontFamily: font[weight ?? defaultWeight[variant]], color: color ?? (muted ? colors.textMuted : colors.text) },
        style,
      ]}
    />
  );
}
