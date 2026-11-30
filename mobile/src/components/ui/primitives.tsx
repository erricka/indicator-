import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, shadow } from '@/theme';

import { AppText } from './AppText';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export type Tone = 'primary' | 'accent' | 'red' | 'green' | 'amber' | 'dark' | 'neutral';

const SOLID: Record<Tone, string> = {
  primary: colors.primary,
  accent: colors.accent,
  red: colors.red,
  green: colors.green,
  amber: colors.amber,
  dark: colors.ink,
  neutral: colors.textMuted,
};
const SOFT: Record<Tone, string> = {
  primary: colors.primarySoft,
  accent: colors.accentSoft,
  red: colors.redSoft,
  green: colors.greenSoft,
  amber: colors.amberSoft,
  dark: colors.headerButton,
  neutral: colors.field,
};

/** Pale circle with a coloured glyph — the icon treatment used on every card. */
export function IconCircle({
  name,
  size = 40,
  tone = 'primary',
  rotate,
}: {
  name: IconName;
  size?: number;
  tone?: Tone;
  /** e.g. '45deg' to turn ↓ into ↙ */
  rotate?: string;
}) {
  return (
    <View style={[styles.iconCircle, { width: size, height: size, backgroundColor: SOFT[tone] }]}>
      <Ionicons
        name={name}
        size={size * 0.48}
        color={tone === 'dark' ? '#fff' : SOLID[tone]}
        style={rotate ? { transform: [{ rotate }] } : undefined}
      />
    </View>
  );
}

/** Round dark button used in headers and over the map (back, filter, more, locate…). */
export function HeaderButton({
  icon,
  onPress,
  label,
  badge,
  size = 47,
  color = colors.headerButton,
  iconColor = colors.textOnDark,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  badge?: boolean;
  size?: number;
  color?: string;
  iconColor?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress }}
      onPress={onPress}
      disabled={!onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.headerButton,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        pressed && { opacity: 0.75 },
      ]}>
      <Ionicons name={icon} size={size * 0.42} color={iconColor} />
      {badge ? <View style={styles.headerBadge} /> : null}
    </Pressable>
  );
}

/**
 * Status label. `pill` is the rounded label from activity cards ("On time");
 * `tile` is the squarer label inside overview tiles that may wrap to two lines;
 * `soft` is a pale chip with coloured text ("In zone").
 */
export function Badge({
  label,
  tone = 'accent',
  variant = 'pill',
}: {
  label: string;
  tone?: Tone;
  variant?: 'pill' | 'tile' | 'soft' | 'outline';
}) {
  if (variant === 'outline' || tone === 'neutral') {
    return (
      <View style={[styles.badge, styles.badgeOutline]}>
        <AppText variant="caption" weight="semibold" muted>
          {label}
        </AppText>
      </View>
    );
  }
  if (variant === 'soft') {
    return (
      <View style={[styles.badge, { backgroundColor: SOFT[tone] }]}>
        <AppText variant="caption" weight="bold" color={SOLID[tone]}>
          {label}
        </AppText>
      </View>
    );
  }
  return (
    <View style={[variant === 'tile' ? styles.badgeTile : styles.badge, { backgroundColor: SOLID[tone] }]}>
      <AppText
        variant="caption"
        weight="bold"
        color="#fff"
        numberOfLines={2}
        style={variant === 'tile' ? styles.badgeTileText : { fontSize: 13 }}>
        {label}
      </AppText>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** White pill with a calendar icon and a date, as in "Thu, Nov 26 2026". */
export function DatePill({ label, onPress, icon = 'calendar-outline' }: { label: string; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      style={({ pressed }) => [styles.datePill, pressed && { opacity: 0.75 }]}>
      <Ionicons name={icon} size={17} color={colors.primary} />
      <AppText variant="label" weight="bold" style={{ fontSize: 14.5 }}>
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
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Full-width rounded button. `dark` is the black "Sign in" / "Check in" button. */
export function Button({ title, onPress, variant = 'dark', icon, iconRight, loading, disabled, style }: ButtonProps) {
  const bg = { dark: colors.button, primary: colors.primary, light: colors.card, danger: colors.redSoft }[variant];
  const fg = { dark: '#fff', primary: '#fff', light: colors.text, danger: colors.red }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg },
        variant === 'light' && styles.buttonLight,
        disabled && !loading && { opacity: 0.35 },
        pressed && { transform: [{ scale: 0.985 }], opacity: 0.9 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={21} color={fg} /> : null}
          <AppText variant="body" weight="bold" color={fg} style={{ fontSize: 16.5 }}>
            {title}
          </AppText>
          {iconRight ? <Ionicons name={iconRight} size={21} color={fg} /> : null}
        </>
      )}
    </Pressable>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="heading">{title}</AppText>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <AppText variant="body" weight="bold" color={colors.accent} style={{ fontSize: 15.5 }}>
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ProgressBar({ value, tone = colors.primary, height = 8 }: { value: number; tone?: string; height?: number }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.progressTrack, { height, borderRadius: height / 2 }]}>
      <View
        style={{
          height,
          borderRadius: height / 2,
          backgroundColor: tone,
          width: pct === 0 ? 0 : `${Math.max(pct * 100, 4)}%`,
        }}
      />
    </View>
  );
}

export function Avatar({ name, size = 56, ring }: { name: string; size?: number; ring?: boolean }) {
  const parts = name.split(/\s+/).filter(Boolean);
  const initials = (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase();
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        ring && { borderWidth: 4, borderColor: '#fff' },
      ]}
      accessibilityLabel={`${name} avatar`}>
      <AppText weight="bold" color="#fff" style={{ fontSize: size * 0.34, lineHeight: size * 0.44 }}>
        {initials}
      </AppText>
    </View>
  );
}

/** iOS-style segmented control: a grey track with a white thumb. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.segTrack} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        const off = disabled || o.disabled;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            disabled={off}
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: !!off }}
            style={[styles.segItem, active && styles.segItemActive, off && !active && { opacity: 0.4 }]}>
            <AppText variant="body" weight="bold" color={active ? colors.text : colors.textMuted} style={{ fontSize: 15 }}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Grey tile with an icon, a small label and a bold value ("Distance · 12 m away"). */
export function InfoTile({
  icon,
  label,
  value,
  valueColor,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string;
  valueColor?: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => [styles.infoTile, pressed && { opacity: 0.8 }]}>
      <Ionicons name={icon} size={22} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <AppText variant="caption" muted style={{ fontSize: 12.5 }}>
          {label}
        </AppText>
        <AppText variant="body" weight="bold" color={valueColor} numberOfLines={1} style={{ fontSize: 15 }}>
          {value}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconCircle: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  headerButton: { alignItems: 'center', justifyContent: 'center' },
  headerBadge: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.notify,
    borderWidth: 2,
    borderColor: colors.headerButton,
  },
  badge: { paddingHorizontal: 11, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' },
  badgeOutline: { borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, paddingVertical: 3 },
  badgeTile: { paddingHorizontal: 5, paddingVertical: 4, borderRadius: 9, maxWidth: 46 },
  badgeTileText: { fontSize: 12, lineHeight: 14, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: 12, ...shadow.card },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.card,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  button: {
    height: 56,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
  },
  buttonLight: { borderWidth: 1.5, borderColor: colors.border },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressTrack: { backgroundColor: '#ECECF1', overflow: 'hidden', flex: 1 },
  avatar: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  segTrack: {
    flexDirection: 'row',
    backgroundColor: colors.sheet,
    borderRadius: 18,
    padding: 5,
  },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 43, borderRadius: 14 },
  segItemActive: { backgroundColor: colors.card, ...shadow.card, shadowOpacity: 0.08 },
  infoTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.field,
    borderRadius: radius.inner,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
});
