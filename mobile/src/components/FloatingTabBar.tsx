import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadow } from '@/theme';

import type { IconName } from './ui/primitives';

const ICONS: Record<string, IconName> = {
  index: 'home-outline',
  history: 'calendar-clear-outline',
  report: 'stats-chart-outline',
  profile: 'person-outline',
};

const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => undefined);
};

function BarButton({
  icon,
  label,
  active,
  onPress,
  onLongPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: !!active }}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && { opacity: 0.8 }]}>
      <Ionicons name={icon} size={23} color="#fff" />
    </Pressable>
  );
}

/**
 * The floating dark pill from the design: Home, History, Check in, Report,
 * Profile. The middle location button opens the full-screen check-in.
 */
export function FloatingTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const tabs = state.routes.map((route, index) => {
    const focused = state.index === index;
    const { options } = descriptors[route.key];
    const label = typeof options.title === 'string' ? options.title : route.name;
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) {
        tick();
        navigateToTab(route.key);
      }
    };
    return (
      <BarButton
        key={route.key}
        icon={ICONS[route.name] ?? 'ellipse-outline'}
        label={label}
        active={focused}
        onPress={onPress}
        onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
      />
    );
  });

  const checkIn = (
    <BarButton
      key="check-in"
      icon="location-outline"
      label="Check in"
      onPress={() => {
        tick();
        router.push('/check-in');
      }}
    />
  );

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14) + 4 }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {tabs.slice(0, 2)}
        {checkIn}
        {tabs.slice(2)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    gap: 8,
    padding: 8,
    borderRadius: 44,
    backgroundColor: colors.tabBar,
    ...shadow.floating,
  },
  item: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.tabIdle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemActive: { backgroundColor: colors.primary },
});
