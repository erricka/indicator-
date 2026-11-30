import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadow } from '@/theme';

import type { IconName } from './ui/primitives';

const ICONS: Record<string, { idle: IconName; active: IconName }> = {
  index: { idle: 'home-outline', active: 'home' },
  history: { idle: 'calendar-outline', active: 'calendar' },
  'check-in': { idle: 'scan-outline', active: 'scan' },
  profile: { idle: 'person-outline', active: 'person' },
};

/** The floating dark pill of round buttons from the design. */
export function FloatingTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const icon = ICONS[route.name] ?? { idle: 'ellipse-outline', active: 'ellipse' };
          const label = typeof options.title === 'string' ? options.title : route.name;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => undefined);
              navigateToTab(route.key);
            }
          };
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              style={({ pressed }) => [styles.item, focused && styles.itemActive, pressed && { opacity: 0.8 }]}>
              <Ionicons
                name={focused ? icon.active : icon.idle}
                size={22}
                color={focused ? '#fff' : 'rgba(255,255,255,0.72)'}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    gap: 10,
    padding: 7,
    borderRadius: 40,
    backgroundColor: colors.tabBar,
    ...shadow.floating,
  },
  item: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.tabIdle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemActive: { backgroundColor: colors.primaryDeep },
});
