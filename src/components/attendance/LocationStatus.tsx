import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Card, IconCircle, type IconName } from '@/components/ui/primitives';
import { formatDistance, type GeofenceResult } from '@/lib/geo/geofence';
import type { LocationPermission } from '@/lib/location/useLiveLocation';
import { colors } from '@/theme';

export type StatusAction = { label: string; onPress: () => void };

type Tone = 'primary' | 'green' | 'orange' | 'red';

type Props = {
  permission: LocationPermission;
  servicesEnabled: boolean | null;
  result: GeofenceResult | null;
  maxAccuracy: number;
  locationError: string | null;
  onRequestPermission: () => void;
  onOpenSettings: () => void;
  onEnableServices: () => void;
  /** Extra actions when outside the area (directions, demo tools). */
  outsideActions?: StatusAction[];
};

type StatusView = { tone: Tone; icon: IconName; title: string; body: string; actions?: StatusAction[]; spinner?: boolean };

/** Explains, in plain words, whether the staff member can punch from where they are. */
export function describeLocation(p: Props): StatusView {
  if (p.permission === 'checking') {
    return { tone: 'primary', icon: 'location-outline', title: 'Checking location access…', body: '', spinner: true };
  }
  if (p.permission === 'undetermined' || p.permission === 'denied') {
    return {
      tone: 'primary',
      icon: 'location-outline',
      title: 'Location access needed',
      body: 'Your location is only read while this screen is open, to confirm you are at an approved work area.',
      actions: [{ label: 'Allow location', onPress: p.onRequestPermission }],
    };
  }
  if (p.permission === 'blocked') {
    return {
      tone: 'red',
      icon: 'location-outline',
      title: 'Location access is turned off',
      body: 'Check-in needs your location. Enable it for Smart Attendance in Settings.',
      actions: [{ label: 'Open Settings', onPress: p.onOpenSettings }],
    };
  }
  if (p.servicesEnabled === false) {
    return {
      tone: 'orange',
      icon: 'navigate-outline',
      title: 'Location services are off',
      body: 'Turn on GPS so we can confirm where you are.',
      actions: [{ label: 'Turn on', onPress: p.onEnableServices }],
    };
  }
  const r = p.result;
  if (!r) {
    return {
      tone: 'primary',
      icon: 'locate-outline',
      title: p.locationError ? 'Still looking for GPS…' : 'Finding your location…',
      body: p.locationError ?? 'This usually takes a few seconds.',
      spinner: true,
    };
  }
  const acc = r.accuracy != null ? `GPS ±${Math.round(r.accuracy)} m` : 'GPS accuracy unknown';
  const area = r.best?.area.name ?? 'your work area';
  switch (r.status) {
    case 'inside':
      return {
        tone: 'green',
        icon: 'shield-checkmark-outline',
        title: `You're at ${area}`,
        body: `${formatDistance(r.best?.distanceToCenter ?? 0)} from the centre · ${acc}`,
      };
    case 'outside':
      return {
        tone: 'red',
        icon: 'walk-outline',
        title: `${formatDistance(r.best?.distanceToEdge ?? 0)} outside ${area}`,
        body: `Move inside the allowed area to check in. ${acc}.`,
        actions: p.outsideActions,
      };
    case 'low_accuracy':
      return {
        tone: 'orange',
        icon: 'cellular-outline',
        title: 'Weak GPS signal',
        body: `${acc}; ±${p.maxAccuracy} m or better is needed. Step outside or near a window.`,
      };
    case 'mocked':
      return {
        tone: 'red',
        icon: 'warning-outline',
        title: 'Simulated location detected',
        body: 'Turn off mock-location or GPS-spoofing apps to check in.',
      };
    case 'no_areas':
      return {
        tone: 'red',
        icon: 'business-outline',
        title: 'No work area assigned',
        body: 'Ask HR to assign you an allowed location.',
      };
  }
}

export function LocationStatus(props: Props) {
  const v = describeLocation(props);
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <IconCircle name={v.icon} size={44} tone={v.tone} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="body" weight="bold" accessibilityRole="header">
            {v.title}
          </AppText>
          {v.body ? (
            <AppText variant="caption" muted>
              {v.body}
            </AppText>
          ) : null}
        </View>
        {v.spinner ? <ActivityIndicator color={colors.primary} /> : null}
      </View>
      {v.actions?.length ? (
        <View style={styles.actions}>
          {v.actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={a.onPress}
              accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
              <AppText variant="label" weight="semibold" color={colors.primaryDeep}>
                {a.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: 56 },
  action: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
  },
});
