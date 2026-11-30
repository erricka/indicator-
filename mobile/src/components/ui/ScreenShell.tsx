import { StatusBar } from 'expo-status-bar';
import type { ReactElement, ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, TAB_BAR_SPACE } from '@/theme';

import { AppText } from './AppText';

type Props = {
  header: ReactNode;
  children: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Leave room for the floating tab bar. */
  withTabBar?: boolean;
};

/**
 * The layout the design's tab screens share: a near-black header and a light
 * rounded sheet holding the scrollable content.
 */
export function ScreenShell({ header, children, refreshControl, contentStyle, withTabBar = true }: Props) {
  const insets = useSafeAreaInsets();
  const bottomSpace = (withTabBar ? TAB_BAR_SPACE : 24) + insets.bottom;
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>{header}</View>
      <View style={styles.sheet}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }, contentStyle]}
          showsVerticalScrollIndicator={false}
          refreshControl={refreshControl}
          keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

/** "View your attendance details / Attendance History" style title block. */
export function ScreenTitle({ eyebrow, title, right }: { eyebrow: string; title: string; right?: ReactNode }) {
  return (
    <View style={styles.titleRow}>
      <View style={{ flex: 1 }}>
        <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} numberOfLines={1} style={{ fontSize: 14 }}>
          {eyebrow}
        </AppText>
        <AppText variant="display" color={colors.textOnDark} numberOfLines={1} adjustsFontSizeToFit>
          {title}
        </AppText>
      </View>
      {right ? <View style={styles.titleRight}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  header: { paddingHorizontal: 20, paddingBottom: 24 },
  sheet: {
    flex: 1,
    marginHorizontal: 8,
    backgroundColor: colors.sheet,
    borderTopLeftRadius: radius.sheet + 4,
    borderTopRightRadius: radius.sheet + 4,
    overflow: 'hidden',
  },
  content: { padding: 14, paddingTop: 18, gap: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleRight: { flexDirection: 'row', gap: 10 },
});
