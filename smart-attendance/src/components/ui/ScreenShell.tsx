import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactElement, ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, TAB_BAR_SPACE } from '@/theme';

import { AppText } from './AppText';

type Props = {
  header: ReactNode;
  children: ReactNode;
  /** Wrap the sheet content in a ScrollView (default). */
  scroll?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Leave room for the floating tab bar. */
  withTabBar?: boolean;
};

/**
 * The layout every screen in the design shares: a near-black header that fades
 * to navy, and a light rounded sheet holding the content.
 */
export function ScreenShell({ header, children, scroll = true, refreshControl, contentStyle, withTabBar = true }: Props) {
  const insets = useSafeAreaInsets();
  const bottomSpace = (withTabBar ? TAB_BAR_SPACE : 24) + insets.bottom;
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <LinearGradient
        colors={[colors.ink, colors.ink, colors.navy]}
        locations={[0, 0.3, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>{header}</View>
      <View style={styles.sheet}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }, contentStyle]}
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.content, { flex: 1, paddingBottom: bottomSpace }, contentStyle]}>{children}</View>
        )}
      </View>
    </View>
  );
}

/** "Time to do what you do best / What's up, Chandra!" style title block. */
export function ScreenTitle({ eyebrow, title, right }: { eyebrow: string; title: string; right?: ReactNode }) {
  return (
    <View style={styles.titleRow}>
      <View style={{ flex: 1 }}>
        <AppText variant="body" weight="regular" color={colors.textOnDarkMuted} numberOfLines={1}>
          {eyebrow}
        </AppText>
        <AppText variant="display" weight="semibold" color={colors.textOnDark} numberOfLines={1} adjustsFontSizeToFit>
          {title}
        </AppText>
      </View>
      {right ? <View style={styles.titleRight}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  header: { paddingHorizontal: 22, paddingBottom: 22 },
  sheet: {
    flex: 1,
    marginHorizontal: 8,
    backgroundColor: colors.sheet,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  content: { padding: 14, paddingTop: 18, gap: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  titleRight: { flexDirection: 'row', gap: 10 },
});
