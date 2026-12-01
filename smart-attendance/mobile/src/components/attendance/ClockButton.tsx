import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AppText } from '@/components/ui/AppText';
import type { IconName } from '@/components/ui/kit';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

export type ClockState = 'in' | 'out' | 'done' | 'waiting' | 'missed' | 'off';

const LOOK: Record<ClockState, { bg: string; title: string; icon: IconName }> = {
  in: { bg: colors.primary, title: 'Clock In', icon: 'enter-outline' },
  out: { bg: colors.primary, title: 'Clock Out', icon: 'exit-outline' },
  done: { bg: colors.green, title: 'Done', icon: 'checkmark-done' },
  waiting: { bg: colors.orange, title: 'Clock In', icon: 'time-outline' },
  missed: { bg: '#9AA3B5', title: 'Missed', icon: 'close-circle-outline' },
  off: { bg: '#9AA3B5', title: 'Day off', icon: 'cafe-outline' },
};

/**
 * The big round button from the design: a soft halo, a solid disc with the
 * action, and — while clocked in — a ring showing how much of the shift is done.
 */
export function ClockButton({ state, subtitle, progress, onPress, size = 172, dim }: {
  state: ClockState; subtitle: string; progress?: number | null; onPress?: () => void; size?: number; dim?: boolean;
}) {
  const look = LOOK[state];
  const [pulse] = useState(() => new Animated.Value(0));
  const active = state === 'in' || state === 'out';
  useEffect(() => {
    if (!active || dim) return;
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [active, dim, pulse]);

  const halo = size * 1.42;
  const ring = size - 14;
  const r = ring / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: halo, height: halo, alignItems: 'center', justifyContent: 'center', opacity: dim ? 0.55 : 1 }}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: halo / 2, backgroundColor: state === 'waiting' ? colors.orangeSoft : colors.primaryHalo }]} />
      {active && !dim && (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: halo / 2, borderWidth: 2, borderColor: colors.primary, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }] }]}
        />
      )}
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole="button"
        accessibilityLabel={`${tr(look.title)}, ${subtitle}`}
        style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.97 : 1 }] }, styles.shadow]}>
        {progress != null && (
          <Svg width={ring} height={ring} style={{ position: 'absolute' }}>
            <Circle cx={r} cy={r} r={r - 2} stroke="rgba(255,255,255,0.25)" strokeWidth={3} fill="none" />
            <Circle
              cx={r} cy={r} r={r - 2} stroke="#fff" strokeWidth={3} fill="none" strokeLinecap="round"
              strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, progress)))} transform={`rotate(-90 ${r} ${r})`}
            />
          </Svg>
        )}
        <Ionicons name={look.icon} size={24} color="#fff" />
        <AppText weight="semibold" color="#fff" style={{ fontSize: size > 120 ? 22 : 15, lineHeight: size > 120 ? 30 : 20, marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>{tr(look.title)}</AppText>
        <AppText variant="caption" color="rgba(255,255,255,0.85)" numberOfLines={1} style={{ maxWidth: size - 32 }}>{subtitle}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { shadowColor: colors.primary, shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
});
