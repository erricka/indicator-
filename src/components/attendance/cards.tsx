import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { MapPattern } from '@/components/ui/MapPattern';
import { Badge, Card, IconCircle, type IconName, type Tone } from '@/components/ui/primitives';
import type { PunchStatus, TimelineEvent } from '@/lib/attendance/rules';
import { clockParts, formatLongDate, fromDateKey } from '@/lib/time';
import { colors, radius } from '@/theme';

export function statusTone(status: PunchStatus | null): Tone {
  if (!status) return 'neutral';
  switch (status.kind) {
    case 'on_time':
      return 'accent';
    case 'overtime':
      return 'green';
    default:
      return 'red';
  }
}

/** "08:52 AM" with the period set smaller and muted, as in the design. */
export function ClockText({
  date,
  size = 'clock',
  fontSize,
}: {
  date: Date | null;
  size?: 'clock' | 'title' | 'hero';
  fontSize?: number;
}) {
  const sized = fontSize ? { fontSize, lineHeight: Math.round(fontSize * 1.2) } : null;
  if (!date) {
    return (
      <AppText variant={size} color={colors.textMuted} style={[{ letterSpacing: 1 }, sized]}>
        --:--
      </AppText>
    );
  }
  const { time, period } = clockParts(date);
  const periodSize = size === 'hero' ? 19 : Math.max(11, Math.round((fontSize ?? 24) * 0.5));
  return (
    <View style={styles.clockRow}>
      <AppText variant={size} style={sized}>
        {time}
      </AppText>
      <AppText
        variant="caption"
        weight="semibold"
        muted
        style={{ fontSize: periodSize, lineHeight: periodSize * 1.25, marginBottom: size === 'hero' ? 6 : 2 }}>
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
  /** Status badge; when absent, a grey "n/a" placeholder can be shown instead. */
  badge?: ReactNode;
  showPlaceholderBadge?: boolean;
  caption: string;
  onPress?: () => void;
};

/**
 * One of the 2×2 tiles on the home screen. The badge sits in the time pill as in
 * the design; on very narrow phones it moves under the pill so the time is never clipped.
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
  const inlineBadge = width === 0 || width >= 160;
  const pillBadge = badge ?? (showPlaceholderBadge ? <Badge label="n/a" variant="outline" /> : null);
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
          <IconCircle name={icon} size={32} rotate={iconRotate} />
          <AppText variant="body" weight="bold" numberOfLines={1} style={{ flex: 1, fontSize: 14 }}>
            {title}
          </AppText>
          <Ionicons name="ellipsis-vertical" size={16} color={colors.textMuted} />
        </View>
        <View style={styles.valuePill}>
          <View style={{ flexShrink: 1 }}>{value}</View>
          {pillBadge && inlineBadge ? <View style={{ marginLeft: 'auto', paddingLeft: 4 }}>{pillBadge}</View> : null}
        </View>
        <View style={styles.captionRow}>
          <AppText variant="body" weight="regular" muted numberOfLines={1} style={{ flex: 1, fontSize: 12.5 }}>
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

/** "Recent activity" / check-in result card with the faded street map on the right. */
export function ActivityCard({ event, showPlace = false }: { event: TimelineEvent; showPlace?: boolean }) {
  const meta = EVENT_META[event.type];
  return (
    <View style={styles.activity}>
      <View style={styles.activityMap} pointerEvents="none">
        <MapPattern seed={event.at.getDate() * 31 + event.at.getHours()} opacity={0.7} />
        <LinearGradient
          colors={['#FFFFFF', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0.25)']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View style={styles.activityHead}>
        <IconCircle name={meta.icon} size={36} rotate={meta.rotate} />
        <View style={{ flex: 1 }}>
          <AppText variant="heading" style={{ fontSize: 16, lineHeight: 21 }}>
            {meta.title}
          </AppText>
          <AppText variant="body" weight="regular" muted style={{ fontSize: 13 }}>
            {formatLongDate(fromDateKey(event.date))}
          </AppText>
        </View>
        {event.status ? <Badge label={event.status.label} tone={statusTone(event.status)} /> : null}
      </View>
      <View style={styles.activityTime}>
        <ClockText date={event.at} fontSize={26} />
        {event.status ? (
          <AppText variant="body" weight="medium" color="#3F4048" style={{ marginLeft: 'auto', fontSize: 14.5 }}>
            {event.status.note}
          </AppText>
        ) : null}
      </View>
      {showPlace && event.areaName ? (
        <View style={styles.place}>
          <Ionicons name="location" size={15} color={colors.primary} />
          <AppText variant="body" weight="medium" color="#3F4048" numberOfLines={1} style={{ fontSize: 14.5 }}>
            {event.areaName}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 24-hour "17:06", as the design uses on compact cards. */
export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function toneColor(tone: Tone): string {
  return tone === 'green' ? colors.green : tone === 'red' ? colors.red : tone === 'accent' ? colors.accent : colors.textMuted;
}

/** Single-row card: icon, title and subtitle left; a 24-hour time and a coloured note right. */
export function CompactCard({
  icon,
  iconRotate,
  title,
  subtitle,
  time,
  note,
  noteTone = 'neutral',
}: {
  icon: IconName;
  iconRotate?: string;
  title: string;
  subtitle: string;
  time: string;
  note?: string;
  noteTone?: Tone;
}) {
  return (
    <Card style={styles.compact}>
      <IconCircle name={icon} size={36} rotate={iconRotate} />
      <View style={{ flex: 1 }}>
        <AppText variant="heading" style={{ fontSize: 16, lineHeight: 21 }}>
          {title}
        </AppText>
        <AppText variant="body" weight="regular" muted numberOfLines={1} style={{ fontSize: 13 }}>
          {subtitle}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="clock" style={{ fontSize: 21, lineHeight: 26 }}>
          {time}
        </AppText>
        {note ? (
          <AppText variant="body" weight="bold" color={toneColor(noteTone)} style={{ fontSize: 13.5 }}>
            {note}
          </AppText>
        ) : null}
      </View>
    </Card>
  );
}

/** Check-out as a compact card ("Check out · 17:06 · Overtime 6m"). */
export function CheckOutCard({ event }: { event: TimelineEvent }) {
  const meta = EVENT_META.check_out;
  return (
    <CompactCard
      icon={meta.icon}
      iconRotate={meta.rotate}
      title={meta.title}
      subtitle={event.areaName ?? ''}
      time={hhmm(event.at)}
      note={event.status?.note}
      noteTone={statusTone(event.status)}
    />
  );
}

export function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <Card style={styles.empty}>
      <IconCircle name={icon} size={52} />
      <AppText variant="body" weight="bold">
        {title}
      </AppText>
      <AppText variant="label" weight="regular" muted style={{ textAlign: 'center' }}>
        {body}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  clockRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  overview: { flex: 1, padding: 12, paddingBottom: 13, gap: 10, borderRadius: 26 },
  overviewHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  valuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.field,
    borderRadius: radius.inner,
    paddingHorizontal: 9,
    minHeight: 52,
  },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 2 },
  activity: {
    borderRadius: 26,
    overflow: 'hidden',
    backgroundColor: colors.card,
    padding: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  activityMap: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '55%' },
  activityHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  activityTime: { flexDirection: 'row', alignItems: 'center' },
  place: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  compact: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, paddingHorizontal: 16, borderRadius: 26 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 24 },
});
