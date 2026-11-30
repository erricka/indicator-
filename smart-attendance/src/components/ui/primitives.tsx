import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, shadow } from '@/theme';

import { AppText } from './AppText';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Lavender circle with an indigo glyph — the icon treatment used on every card. */
export function IconCircle({
  name,
  size = 34,
  tone = 'primary',
  rotate,
}: {
  name: IconName;
  size?: number;
  tone?: 'primary' | 'orange' | 'red' | 'green' | 'dark';
  /** e.g. '45deg' to turn ↓ into ↙ */
  rotate?: string;
}) {
  const palette = {
    primary: [colors.primarySoft, colors.primary],
    orange: [colors.orangeSoft, colors.orange],
    red: [colors.redSoft, colors.red],
    green: [colors.greenSoft, colors.green],
    dark: [colors.overlayButton, colors.textOnDark],
  }[tone];
  return (
    <View style={[styles.iconCircle, { width: size, height: size, backgroundColor: palette[0] }]}>
      <Ionicons
        name={name}
        size={size * 0.5}
        color={palette[1]}
        style={rotate ? { transform: [{ rotate }] } : undefined}
      />
    </View>
  );
}

/** Round icon button for the dark header (grid, bell, chevrons…). */
export function HeaderButton({
  icon,
  onPress,
  label,
  badge,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  badge?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.headerButton, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color={colors.textOnDark} />
      {badge ? <View style={styles.headerBadge} /> : null}
    </Pressable>
  );
}

export type BadgeTone = 'orange' | 'red' | 'primary' | 'green' | 'neutral';

/** Status pill: "On time", "Too Early", "n/a". */
export function Badge({ label, tone = 'orange', outline }: { label: string; tone?: BadgeTone; outline?: boolean }) {
  const bg = {
    orange: colors.orange,
    red: colors.red,
    primary: colors.primary,
    green: colors.green,
    neutral: colors.field,
  }[tone];
  if (outline || tone === 'neutral') {
    return (
      <View style={[styles.badge, styles.badgeOutline]}>
        <AppText variant="caption" muted>
          {label}
        </AppText>
      </View>
    );
  }
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <AppText variant="caption" weight="semibold" color="#fff">
        {label}
      </AppText>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** White pill with a calendar icon and a date, as in "Wed, Jul 22 2024". */
export function DatePill({ label, onPress, icon = 'calendar' }: { label: string; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      style={({ pressed }) => [styles.datePill, pressed && { opacity: 0.75 }]}>
      <Ionicons name={icon} size={16} color={colors.primary} />
      <AppText variant="label" weight="medium">
        {label}
      </AppText>
    </Pressable>
  );
}

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: 'dark' | 'primary' | 'light' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Full-width rounded button. `dark` is the black "Check in" button from the design. */
export function Button({ title, onPress, variant = 'dark', icon, loading, disabled, style }: ButtonProps) {
  const bg = { dark: colors.button, primary: colors.primary, light: colors.card, danger: colors.redSoft }[variant];
  const fg = { dark: '#fff', primary: '#fff', light: colors.text, danger: colors.red }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg },
        variant === 'light' && styles.buttonLight,
        disabled && !loading && { opacity: 0.4 },
        pressed && { transform: [{ scale: 0.985 }], opacity: 0.9 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
          <AppText variant="body" weight="semibold" color={fg} style={{ fontSize: 16.5 }}>
            {title}
          </AppText>
        </>
      )}
    </Pressable>
  );
}

/** Thin vertical rule used inside the time pills. */
export function Divider() {
  return <View style={styles.divider} />;
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="heading">{title}</AppText>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <AppText variant="body" weight="semibold" color={colors.orange}>
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ProgressBar({ value, tone = colors.primaryDeep }: { value: number; tone?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${pct * 100}%`, backgroundColor: tone }]} />
    </View>
  );
}

export function Avatar({ name, size = 56, ring }: { name: string; size?: number; ring?: boolean }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        ring && { borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)' },
      ]}
      accessibilityLabel={`${name} avatar`}>
      <AppText weight="bold" color="#fff" style={{ fontSize: size * 0.36, lineHeight: size * 0.46 }}>
        {initials}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  iconCircle: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  headerButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.overlayButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadge: {
    position: 'absolute',
    top: 14,
    right: 15,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.orange,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  badgeOutline: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 12, ...shadow.card },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  button: {
    height: 58,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
  },
  buttonLight: { borderWidth: 1, borderColor: colors.border },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginHorizontal: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.field, overflow: 'hidden', flex: 1 },
  progressFill: { height: 8, borderRadius: 4 },
  avatar: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
