import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View,
  type RefreshControlProps, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getLang, tr } from '@/lib/i18n';
import { colors, font, fontKm, radius, shadow } from '@/theme';

import { AppText } from './AppText';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'orange' | 'gray';

export const TONE: Record<Tone, { fg: string; bg: string }> = {
  blue: { fg: colors.primary, bg: colors.primarySoft },
  green: { fg: colors.green, bg: colors.greenSoft },
  amber: { fg: colors.amber, bg: colors.amberSoft },
  red: { fg: colors.red, bg: colors.redSoft },
  purple: { fg: colors.purple, bg: colors.purpleSoft },
  orange: { fg: colors.orange, bg: colors.orangeSoft },
  gray: { fg: colors.textMuted, bg: '#EEF1F6' },
};

/** Page frame: safe area, optional back header, scrolling body. */
export function Screen({
  title, back, right, children, refreshControl, scroll = true, padded = true, tabBar = false, footer,
}: {
  title?: string; back?: boolean; right?: ReactNode; children: ReactNode; refreshControl?: React.ReactElement<RefreshControlProps>;
  scroll?: boolean; padded?: boolean; tabBar?: boolean; footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const body = { paddingHorizontal: padded ? 20 : 0, paddingBottom: (tabBar ? 96 : 24) + (footer ? 0 : insets.bottom) };
  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: insets.top }}>
      {(title || back) && (
        <View style={styles.header}>
          {back ? (
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={styles.back} hitSlop={8} accessibilityLabel={tr('Back')}>
              <Ionicons name="chevron-back" size={20} color={colors.text} />
            </Pressable>
          ) : <View style={{ width: 40 }} />}
          <AppText variant="heading" style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>{title}</AppText>
          <View style={{ minWidth: 40, alignItems: 'flex-end' }}>{right}</View>
        </View>
      )}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView contentContainerStyle={body} refreshControl={refreshControl} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, body]}>{children}</View>
        )}
        {footer && <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>{footer}</View>}
      </KeyboardAvoidingView>
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }, style]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonProps = {
  title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success'; icon?: IconName;
  loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; size?: 'md' | 'sm';
};

export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, style, size = 'md' }: ButtonProps) {
  const bg = { primary: colors.primary, secondary: colors.card, danger: colors.red, ghost: 'transparent', success: colors.green }[variant];
  const fg = variant === 'secondary' || variant === 'ghost' ? colors.text : '#fff';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        size === 'sm' && { minHeight: 40, paddingHorizontal: 14 },
        { backgroundColor: bg, borderColor: variant === 'secondary' ? colors.borderStrong : bg, opacity: disabled ? 0.5 : pressed ? 0.88 : 1 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={fg} />}
          <AppText variant={size === 'sm' ? 'label' : 'body'} weight="medium" color={fg} style={{ flexShrink: 1, textAlign: 'center' }}>{title}</AppText>
        </>
      )}
    </Pressable>
  );
}

export function Chip({ label, tone = 'gray', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  return (
    <View style={[styles.chip, { backgroundColor: TONE[tone].bg }]}>
      {icon && <Ionicons name={icon} size={12} color={TONE[tone].fg} />}
      <AppText variant="caption" weight="medium" color={TONE[tone].fg}>{label}</AppText>
    </View>
  );
}

export function IconTile({ icon, tone = 'blue', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE[tone].bg }}>
      <Ionicons name={icon} size={size * 0.5} color={TONE[tone].fg} />
    </View>
  );
}

const AVATAR = ['#F97316', '#0EA5E9', '#8B5CF6', '#10B981', '#EC4899', '#F59E0B', '#6366F1', '#14B8A6'];
export function Avatar({ name, size = 44, src }: { name: string; size?: number; src?: string | null }) {
  if (src) return <Image source={{ uri: src }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: '#fff', backgroundColor: colors.border }} />;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  const bg = AVATAR[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' }}>
      <AppText weight="semibold" color="#fff" style={{ fontSize: size * 0.36, lineHeight: size * 0.5 }}>{initials}</AppText>
    </View>
  );
}

export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <View style={styles.segment}>
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable key={i.value} onPress={() => onChange(i.value)} style={[styles.segmentItem, on && { backgroundColor: colors.card, ...shadow.card }]}>
            <AppText variant="label" weight={on ? 'semibold' : 'medium'} color={on ? colors.text : colors.textMuted} numberOfLines={1}>{i.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, error, hint, children }: { label?: string; error?: string | null; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      {label && <AppText variant="label" weight="medium">{label}</AppText>}
      {children}
      {error ? <AppText variant="caption" color={colors.red}>{error}</AppText> : hint ? <AppText variant="caption" muted>{hint}</AppText> : null}
    </View>
  );
}

export function Input({ icon, style, multiline, ...rest }: TextInputProps & { icon?: IconName }) {
  return (
    <View style={[styles.input, multiline && { height: 96, alignItems: 'flex-start', paddingTop: 12 }]}>
      {icon && <Ionicons name={icon} size={18} color={colors.textSubtle} />}
      <TextInput
        placeholderTextColor={colors.textSubtle}
        {...rest}
        multiline={multiline}
        style={[{ flex: 1, fontFamily: getLang() === 'km' ? fontKm.regular : font.regular, fontSize: 14, color: colors.text, height: multiline ? 76 : 48, textAlignVertical: multiline ? 'top' : 'center' }, style]}
      />
    </View>
  );
}

/** A choice that looks like an input; opens a picker sheet. */
export function SelectBox({ value, placeholder, icon, onPress }: { value?: string | null; placeholder: string; icon?: IconName; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.input}>
      {icon && <Ionicons name={icon} size={18} color={colors.textSubtle} />}
      <AppText style={{ flex: 1 }} color={value ? colors.text : colors.textSubtle} numberOfLines={1}>{value || placeholder}</AppText>
      <Ionicons name="chevron-down" size={16} color={colors.textSubtle} />
    </Pressable>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
        <View style={styles.handle} />
        {title && <AppText variant="heading" style={{ textAlign: 'center', marginBottom: 16 }}>{title}</AppText>}
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionTitle}>
      <AppText variant="heading">{title}</AppText>
      {action && <Pressable onPress={onAction} hitSlop={8}><AppText variant="label" weight="semibold" color={colors.primary}>{action}</AppText></Pressable>}
    </View>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 6 }}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
        <Ionicons name={icon} size={24} color={colors.textSubtle} />
      </View>
      <AppText variant="heading" style={{ textAlign: 'center' }}>{title}</AppText>
      {body && <AppText muted style={{ textAlign: 'center' }}>{body}</AppText>}
      {action && <View style={{ marginTop: 12 }}>{action}</View>}
    </View>
  );
}

export function Banner({ tone = 'red', icon = 'alert-circle', text }: { tone?: Tone; icon?: IconName; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: radius.inner, backgroundColor: TONE[tone].bg }}>
      <Ionicons name={icon} size={18} color={TONE[tone].fg} />
      <AppText variant="label" color={TONE[tone].fg} style={{ flex: 1 }}>{text}</AppText>
    </View>
  );
}

export function Fab({ icon = 'add', onPress, label }: { icon?: IconName; onPress: () => void; label: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={({ pressed }) => [styles.fab, { bottom: 24 + insets.bottom, opacity: pressed ? 0.9 : 1 }]}>
      <Ionicons name={icon} size={28} color="#fff" />
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 56, gap: 8 },
  back: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: colors.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, padding: 16 },
  button: { minHeight: 52, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  segment: { flexDirection: 'row', backgroundColor: '#EBEFF6', borderRadius: 12, padding: 4, gap: 4 },
  segmentItem: { flex: 1, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  input: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 14 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: 20, paddingTop: 10, maxHeight: '88%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginBottom: 16 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  fab: { position: 'absolute', right: 20, width: 60, height: 60, borderRadius: 30, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', ...shadow.raised },
});
