import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AppText } from '@/components/ui/AppText';
import type { WeekBar } from '@/lib/attendance/report';
import { colors } from '@/theme';

/** Ring chart with the percentage in the middle (the "92% Attendance" donut). */
export function Donut({
  value,
  label,
  size = 118,
  stroke = 18,
}: {
  value: number | null;
  label: string;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = value == null ? 0 : Math.max(0, Math.min(1, value));
  // Leave a small gap at the top like the design, unless the ring is full.
  const arc = pct >= 0.999 ? c : Math.max(0, c * pct - stroke * 0.6);
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${Math.round(pct * 100)}% ${label}`}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#ECECF1" strokeWidth={stroke} fill="none" />
        {pct > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={colors.primary}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${arc} ${c}`}
            fill="none"
            transform={`rotate(-90 ${size / 2} ${size / 2}) rotate(${(stroke * 0.3 * 360) / c} ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <AppText variant="title" weight="extrabold" style={{ fontSize: pct >= 0.995 ? 23 : 26, lineHeight: 31 }}>
          {value == null ? '—' : `${Math.round(pct * 100)}%`}
        </AppText>
        <AppText variant="caption" muted style={{ fontSize: 12 }}>
          {label}
        </AppText>
      </View>
    </View>
  );
}

/** Seven bars, Monday first: past days blue, today black, future days as grey stubs. */
export function WeekChart({ bars, scaleHours = 9 }: { bars: WeekBar[]; scaleHours?: number }) {
  const max = Math.max(scaleHours, ...bars.map((b) => b.hours ?? 0));
  const H = 72;
  return (
    <View style={styles.chart} accessibilityRole="image" accessibilityLabel="Working hours this week">
      {bars.map((b) => {
        const empty = b.hours == null || b.hours < 0.05;
        const h = empty ? 7 : Math.max(18, (b.hours! / max) * H);
        return (
          <View key={b.key} style={styles.col}>
            <AppText variant="caption" weight="bold" color="#3F4048" style={{ opacity: empty ? 0 : 1 }}>
              {empty ? '0' : b.hours!.toFixed(1)}
            </AppText>
            <View
              style={[
                styles.bar,
                { height: h, backgroundColor: empty ? '#ECEDF1' : b.isToday ? colors.ink : colors.primary },
                empty && { borderRadius: 4 },
              ]}
            />
            <AppText variant="body" weight="regular" muted>
              {b.letter}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: 6 },
  col: { flex: 1, alignItems: 'center', gap: 8 },
  bar: { width: '56%', borderRadius: 12 },
});
