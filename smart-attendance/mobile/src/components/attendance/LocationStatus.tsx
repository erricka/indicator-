import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import type { IconName, Tone } from '@/components/ui/primitives';
import type { WorkMode } from '@/lib/api/types';
import { formatDistance, type GeofenceResult } from '@/lib/geo/geofence';
import type { LocationPermission } from '@/lib/location/useLiveLocation';
import { colors, radius } from '@/theme';

export type StatusAction = { label: string; onPress: () => void };

type Props = {
  mode: WorkMode;
  permission: LocationPermission;
  servicesEnabled: boolean | null;
  result: GeofenceResult | null;
  maxAccuracy: number;
  onRequestPermission: () => void;
  onOpenSettings: () => void;
  onEnableServices: () => void;
  /** Extra actions when outside the office area (directions, demo tools). */
  outsideActions?: StatusAction[];
};

type Notice = { tone: Tone; icon: IconName; text: string; actions?: StatusAction[] };

/** The one thing blocking a punch, in plain words, or null when nothing is. */
export function locationNotice(p: Props): Notice | null {
  if (p.permission === 'undetermined' || p.permission === 'denied') {
    return {
      tone: 'primary',
      icon: 'location-outline',
      text: 'Allow location so we can confirm where you are. It is only read while this screen is open.',
      actions: [{ label: 'Allow location', onPress: p.onRequestPermission }],
    };
  }
  if (p.permission === 'blocked') {
    return {
      tone: 'red',
      icon: 'location-outline',
      text: 'Location access is turned off for this app.',
      actions: [{ label: 'Open Settings', onPress: p.onOpenSettings }],
    };
  }
  if (p.servicesEnabled === false) {
    return {
      tone: 'amber',
      icon: 'navigate-outline',
      text: 'Location services are off. Turn on GPS to check in.',
      actions: [{ label: 'Turn on', onPress: p.onEnableServices }],
    };
  }
  const r = p.result;
  if (!r) return null;
  const acc = r.accuracy != null ? `±${Math.round(r.accuracy)} m` : 'unknown';
  switch (r.status) {
    case 'outside':
      return {
        tone: 'red',
        icon: 'walk-outline',
        text: `You're ${formatDistance(r.best?.distanceToEdge ?? 0)} outside ${r.best?.area.name ?? 'the office'}. Move inside the zone to ${p.mode === 'office' ? 'check in' : 'continue'}.`,
        actions: p.outsideActions,
      };
    case 'low_accuracy':
      return {
        tone: 'amber',
        icon: 'cellular-outline',
        text: `Weak GPS signal (${acc}; ±${p.maxAccuracy} m needed). Step outside or near a window.`,
      };
    case 'mocked':
      return {
        tone: 'red',
        icon: 'warning-outline',
        text: 'A simulated location was detected. Turn off mock-location apps to check in.',
      };
    case 'no_areas':
      return {
        tone: 'red',
        icon: 'business-outline',
        text: 'No office is assigned to you. Choose Remote or Field if you are allowed, or contact HR.',
      };
    default:
      return null;
  }
}

const FG: Record<Tone, string> = {
  primary: colors.primary,
  accent: colors.accent,
  red: colors.red,
  green: colors.green,
  amber: colors.amber,
  dark: colors.text,
  neutral: colors.textMuted,
};
const BG: Record<Tone, string> = {
  primary: colors.primarySoft,
  accent: colors.accentSoft,
  red: colors.redSoft,
  green: colors.greenSoft,
  amber: colors.amberSoft,
  dark: colors.field,
  neutral: colors.field,
};

export function Banner({ notice }: { notice: Notice }) {
  return (
    <View style={[styles.banner, { backgroundColor: BG[notice.tone] }]} accessibilityRole="alert">
      <View style={styles.row}>
        <Ionicons name={notice.icon} size={20} color={FG[notice.tone]} />
        <AppText variant="label" weight="semibold" color={FG[notice.tone]} style={{ flex: 1 }}>
          {notice.text}
        </AppText>
      </View>
      {notice.actions?.length ? (
        <View style={styles.actions}>
          {notice.actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={a.onPress}
              accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
              <AppText variant="label" weight="bold" color={FG[notice.tone]}>
                {a.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.inner, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: 30 },
  action: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff' },
});
