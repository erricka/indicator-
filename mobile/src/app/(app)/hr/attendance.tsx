import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { PersonDayRow } from '@/components/hr/PersonDayRow';
import { AppText } from '@/components/ui/AppText';
import { Banner, Card, Empty, Screen } from '@/components/ui/kit';
import { errorMessage, useDashboard } from '@/lib/api/queries';
import type { DayRow, DayStatus } from '@/lib/api/types';
import { companyToday, fmt, isoDate, parseDate } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type Filter = 'all' | 'in' | 'late' | 'leave' | 'absent' | 'not_yet' | 'off';
const IN: DayStatus[] = ['present', 'late', 'early', 'incomplete', 'in_progress', 'rest_day_work'];
const MATCH: Record<Filter, (r: DayRow) => boolean> = {
  all: () => true,
  in: (r) => IN.includes(r.status),
  late: (r) => r.status === 'late',
  leave: (r) => r.status === 'leave',
  absent: (r) => r.status === 'absent',
  not_yet: (r) => r.status === 'not_yet',
  off: (r) => ['holiday', 'weekend', 'day_off'].includes(r.status),
};
const LABEL: Record<Filter, string> = { all: 'All', in: 'Checked in', late: 'Late', leave: 'On leave', absent: 'Absent', not_yet: 'Not yet', off: 'Off today' };
const shift = (d: string, n: number) => {
  const x = parseDate(d);
  x.setDate(x.getDate() + n);
  return isoDate(x);
};

/** Everyone's attendance for one day, step back through earlier days, filter by status. */
export default function AttendanceByDay() {
  const params = useLocalSearchParams<{ filter?: Filter }>();
  const today = companyToday();
  const [date, setDate] = useState(today);
  const [filter, setFilter] = useState<Filter>(params.filter && params.filter in MATCH ? params.filter : 'all');
  const dash = useDashboard(date);
  const rows = [...(dash.data?.attendance ?? []), ...(dash.data?.away ?? [])].sort((a, b) => a.user.name.localeCompare(b.user.name));
  const shown = rows.filter(MATCH[filter]);
  const filters = (Object.keys(MATCH) as Filter[]).filter((f) => f === 'all' || f === filter || rows.some(MATCH[f]));

  return (
    <Screen title={tr('Attendance')} back refreshControl={<RefreshControl refreshing={dash.isRefetching} onRefresh={() => void dash.refetch()} tintColor={colors.primary} />}>
      <Card style={styles.dayBar}>
        <Pressable onPress={() => setDate(shift(date, -1))} style={styles.step} accessibilityLabel={tr('Previous day')}>
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText weight="semibold">{fmt.dayLabel(date)}</AppText>
          <AppText variant="caption" muted>{date === today ? tr('Today') : date === shift(today, -1) ? tr('Yesterday') : formatYear(date)}</AppText>
        </View>
        <Pressable onPress={() => setDate(shift(date, 1))} disabled={date >= today} style={[styles.step, date >= today && { opacity: 0.3 }]} accessibilityLabel={tr('Next day')}>
          <Ionicons name="chevron-forward" size={20} color={colors.text} />
        </Pressable>
      </Card>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        {filters.map((f) => {
          const on = f === filter;
          return (
            <Pressable key={f} onPress={() => setFilter(f)} style={[styles.pill, on && styles.pillOn]}>
              <AppText variant="label" weight="medium" color={on ? '#fff' : colors.text}>{tr(LABEL[f])}</AppText>
              <View style={[styles.count, on && { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
                <AppText variant="caption" weight="semibold" color={on ? '#fff' : colors.textMuted}>{rows.filter(MATCH[f]).length}</AppText>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {dash.error && <View style={{ marginTop: 14 }}><Banner text={errorMessage(dash.error) ?? ''} /></View>}
      <View style={{ gap: 10, marginTop: 14 }}>
        {!dash.isLoading && shown.length === 0 && <Card><Empty icon="people-outline" title={tr('Nobody here')} body={tr('No one matches this filter on this day.')} /></Card>}
        {shown.map((r) => <PersonDayRow key={r.user.id} row={r} />)}
      </View>
    </Screen>
  );
}

const formatYear = (d: string) => parseDate(d).getFullYear().toString();

const styles = StyleSheet.create({
  dayBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 8, marginTop: 4 },
  step: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingLeft: 14, paddingRight: 6, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  count: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
});
