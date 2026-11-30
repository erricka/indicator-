import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { MapPattern } from '@/components/ui/MapPattern';
import { Badge, Card, Divider, IconCircle, type BadgeTone, type IconName } from '@/components/ui/primitives';
import type { PunchStatus, TimelineEvent } from '@/lib/attendance/rules';
import { clockParts, formatLongDate, fromDateKey } from '@/lib/time';
import { colors, radius } from '@/theme';

export function statusTone(status: PunchStatus | null): BadgeTone {
  if (!status) return 'neutral';
  switch (status.kind) {
    case 'on_time':
      return 'orange';
    case 'overtime':
      return 'primary';
    default:
      return 'red';
  }
}

/** "09:10 AM" with the period set smaller and muted, as in the design. */
export function ClockText({ date, size = 'clock' }: { date: Date | null; size?: 'clock' | 'title' }) {
  if (!date) {
    return (
      <AppText variant={size} weight="semibold" style={{ letterSpacing: 2 }}>
        --:--
      </AppText>
    );
  }
  const { time, period } = clockParts(date);
  return (
    <View style={styles.clockRow}>
      <AppText variant={size} weight="semibold">
        {time}
      </AppText>
      <AppText variant="caption" muted style={{ marginBottom: 3 }}>
        {period}
      </AppText>
    </View>
  );
}

type OverviewCardProps = {
  icon: IconName;
  iconRotate?: string;
  title: string;
  value: ReactNode;
  /** Status badge; when absent, wide tiles show an "n/a" placeholder like the design. */
  badge?: ReactNode;
  showPlaceholderBadge?: boolean;
  caption: string;
  onPress?: () => void;
};

/**
 * One of the 2×2 tiles on the home screen (Check in, Check out, Break, Overtime).
 * On narrow phones the status badge moves from the time pill to the caption row
 * so the time is never clipped.
 */
export function OverviewCard({
  icon,
  iconRotate,
  title,
  value,
  badge,
  showPlaceholderBadge,
  caption,
  onPress,
}: OverviewCardProps) {
  const [width, setWidth] = useState(0);
  const inlineBadge = width >= 212; // room for "09:10 AM | Too early"
  const showMore = width >= 164;
  const pillBadge = badge ?? (showPlaceholderBadge ? <Badge label="n/a" tone="neutral" /> : null);
  return (
    <Pressable
      style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.85 }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${caption}`}>
      <Card style={styles.overview}>
        <View style={styles.overviewHead}>
          <IconCircle name={icon} size={36} rotate={iconRotate} />
          <AppText variant="label" weight="medium" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
            {title}
          </AppText>
          {showMore ? (
            <View style={styles.more}>
              <Ionicons name="ellipsis-vertical" size={14} color={colors.text} />
            </View>
          ) : null}
        </View>
        <View style={styles.valuePill}>
          <View style={{ flexShrink: 1 }}>{value}</View>
          {pillBadge && inlineBadge ? (
            <>
              <Divider />
              <View style={{ marginLeft: 'auto' }}>{pillBadge}</View>
            </>
          ) : null}
        </View>
        <View style={styles.captionRow}>
          <AppText variant="caption" muted numberOfLines={1} style={{ flex: 1 }}>
            {caption}
          </AppText>
          {badge && !inlineBadge ? badge : null}
        </View>
      </Card>
    </Pressable>
  );
}

const EVENT_META: Record<TimelineEvent['type'], { title: string; icon: IconName; rotate?: string }> = {
  check_in: { title: 'Check in', icon: 'arrow-down', rotate: '45deg' },
  check_out: { title: 'Check out', icon: 'arrow-up', rotate: '45deg' },
  break_start: { title: 'Break started', icon: 'cafe-outline' },
  break_end: { title: 'Break ended', icon: 'play-outline' },
};

/** "Recent activity" / "Result by date" card with the faded street-map background. */
export function ActivityCard({ event }: { event: TimelineEvent }) {
  const meta = EVENT_META[event.type];
  return (
    <View style={styles.activity}>
      <MapPattern seed={event.at.getDate() * 31 + event.at.getHours()} opacity={0.55} />
      <LinearGradient
        colors={['rgba(255,255,255,0.97)', 'rgba(255,255,255,0.78)', 'rgba(255,255,255,0.35)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.activityHead}>
        <IconCircle name={meta.icon} size={40} rotate={meta.rotate} />
        <View style={{ flex: 1 }}>
          <AppText variant="body" weight="semibold">
            {meta.title}
          </AppText>
          <AppText variant="caption" muted>
            {formatLongDate(fromDateKey(event.date))}
          </AppText>
        </View>
        {event.status ? <Badge label={event.status.label} tone={statusTone(event.status)} /> : null}
      </View>
      <View style={styles.activityTime}>
        <ClockText date={event.at} size="title" />
        {event.status ? (
          <AppText variant="caption" muted style={{ marginLeft: 'auto' }}>
            {event.status.note}
          </AppText>
        ) : null}
      </View>
      {event.areaName ? (
        <View style={styles.place}>
          <Ionicons name="location" size={15} color={colors.primary} />
          <AppText variant="caption" muted numberOfLines={1}>
            {event.areaName}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

export function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <Card style={styles.empty}>
      <IconCircle name={icon} size={48} />
      <AppText variant="body" weight="semibold">
        {title}
      </AppText>
      <AppText variant="caption" muted style={{ textAlign: 'center' }}>
        {body}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  clockRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  overview: { flex: 1, padding: 8, gap: 8 },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4, minHeight: 24 },
  overviewHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  more: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.field,
    borderRadius: radius.inner,
    paddingHorizontal: 10,
    minHeight: 52,
  },
  activity: {
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: colors.card,
    padding: 14,
    gap: 10,
  },
  activityHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  activityTime: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderRadius: radius.inner,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  place: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 24 },
});
