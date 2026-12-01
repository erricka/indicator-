import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Card, Chip } from '@/components/ui/kit';
import type { DayRow } from '@/lib/api/types';
import { STATUS, fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

/** One person's day for HR: who, where they work, punches and status. Opens their profile. */
export function PersonDayRow({ row }: { row: DayRow }) {
  const s = STATUS[row.status] ?? STATUS.upcoming;
  const ins = row.punches.filter((p) => p.type === 'in');
  const outs = row.punches.filter((p) => p.type === 'out');
  const detail = row.leave
    ? tr(row.leave.name)
    : row.holiday
      ? row.holiday
      : ins.length
        ? `${tr('In')} ${ins[0].time}${outs.length ? `  ·  ${tr('Out')} ${outs[outs.length - 1].time}` : ''}`
        : [row.user.department, row.user.position].filter(Boolean).join(' · ') || row.user.employee_code;
  return (
    <Card onPress={() => router.push({ pathname: '/hr/employees/[id]', params: { id: String(row.user.id) } })} style={styles.row}>
      <Avatar name={row.user.name} size={42} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText weight="semibold" numberOfLines={1}>{row.user.name}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {ins.length > 0 && <Ionicons name="time-outline" size={13} color={colors.textMuted} />}
          <AppText variant="caption" muted numberOfLines={1} style={{ flex: 1 }}>{detail}</AppText>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Chip label={tr(s.label)} tone={s.tone} />
        {row.worked_minutes > 0 && <AppText variant="caption" muted>{fmt.short(row.worked_minutes)}</AppText>}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 } });
