import { StyleSheet, Text, type TextProps } from 'react-native';

import { getLang } from '@/lib/i18n';
import { colors, font, fontKm, type FontWeight } from '@/theme';

type Variant = 'hero' | 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption' | 'clock';

const variants = StyleSheet.create({
  hero: { fontSize: 30, lineHeight: 38, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  display: { fontSize: 24, lineHeight: 32, letterSpacing: -0.3 },
  title: { fontSize: 20, lineHeight: 28, letterSpacing: -0.2 },
  heading: { fontSize: 16, lineHeight: 24 },
  body: { fontSize: 14, lineHeight: 21 },
  label: { fontSize: 13, lineHeight: 19 },
  caption: { fontSize: 12, lineHeight: 17 },
  clock: { fontSize: 22, lineHeight: 30, letterSpacing: -0.2, fontVariant: ['tabular-nums'] },
});

const defaultWeight: Record<Variant, FontWeight> = {
  hero: 'semibold',
  display: 'semibold',
  title: 'semibold',
  heading: 'semibold',
  body: 'regular',
  label: 'medium',
  caption: 'regular',
  clock: 'semibold',
};

export type AppTextProps = TextProps & {
  variant?: Variant;
  weight?: FontWeight;
  color?: string;
  muted?: boolean;
};

/**
 * Text in the app's typeface. Android ignores `fontWeight` for custom fonts,
 * so each weight maps to its own Poppins family.
 */
export function AppText({ variant = 'body', weight, color, muted, style, ...rest }: AppTextProps) {
  const km = getLang() === 'km';
  const w = weight ?? defaultWeight[variant];
  return (
    <Text
      {...rest}
      style={[
        variants[variant],
        // Khmer stacks vowels and subscripts above and below the line, so it needs more height.
        km && { lineHeight: Math.round((variants[variant].lineHeight ?? 20) * 1.3) },
        { fontFamily: (km ? fontKm : font)[w], color: color ?? (muted ? colors.textMuted : colors.text) },
        style,
      ]}
    />
  );
}
