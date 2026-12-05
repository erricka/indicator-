import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Card, Chip, Screen, Sheet, TONE } from '@/components/ui/kit';
import { useHistory } from '@/lib/api/queries';
import type { Day } from '@/lib/api/types';
import { companyToday, fmt, monthKey, parseDate, STATUS } from '@/lib/format';
import { colors } from '@/theme';
import { tr, formatDate, WEEK_INITIALS } from '@/lib/i18n';

const REST = ['weekend', 'holiday', 'day_off'];

export default function HistoryScreen() {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [open, setOpen] = useState<Day | null>(null);
  const q = useHistory(month);
  const shift = (n: number) => { const d = parseDate(`${month}-01`); setMonth(monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1))); };
  const s = q.data?.summary;
  const days = (q.data?.data ?? []).filter((d) => d.status !== 'upcoming');
  const first = parseDate(`${month}-01`);
  const lead = (first.getDay() + 6) % 7;
  const today = companyToday();

  return (
    <Screen title={tr('My Report')} tabBar refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}>
      <View style={styles.monthBar}>
        <Pressable onPress={() => shift(-1)} style={styles.nav} accessibilityLabel={tr('Previous month')}><Ionicons name="chevron-back" size={18} color={colors.text} /></Pressable>
        <AppText variant="heading">{fmt.month(month)}</AppText>
        <Pressable onPress={() => shift(1)} style={styles.nav} accessibilityLabel={tr('Next month')}><Ionicons name="chevron-forward" size={18} color={colors.text} /></Pressable>
      </View>

      <View style={styles.stats}>
        {[
          [tr('Present'), s ? `${s.present_days}/${s.working_days_to_date}` : '—', colors.green],
          [tr('Late'), s?.late_count ?? '—', colors.amber],
          [tr('Absent'), s?.absent_days ?? '—', colors.red],
          [tr('Hours'), s ? fmt.hours(s.worked_minutes) : '—', colors.primary],
        ].map(([l, v, c]) => (
          <View key={l as string} style={styles.stat}>
            <AppText weight="semibold" style={{ fontSize: 18, lineHeight: 26 }} color={c as string}>{String(v)}</AppText>
            <AppText variant="caption" muted>{l as string}</AppText>
          </View>
        ))}
      </View>

      <Card style={{ marginTop: 14 }}>
        <View style={styles.calendar}>
          {WEEK_INITIALS().map((d, i) => <AppText key={i} variant="caption" muted style={styles.calHead}>{d}</AppText>)}
          {Array.from({ length: lead }).map((_, i) => <View key={`b${i}`} style={styles.calCell} />)}
          {(q.data?.data ?? []).map((d) => {
            const tone = d.status === 'upcoming' ? null : TONE[STATUS[d.status].tone];
            const rest = REST.includes(d.status);
            return (
              <Pressable key={d.date} onPress={() => d.status !== 'upcoming' && setOpen(d)} style={styles.calCell}>
                <View style={[styles.calDay, tone && !rest && { backgroundColor: tone.bg }, d.date === today && { borderWidth: 1.5, borderColor: colors.primary }]}>
                  <AppText variant="label" weight={rest ? 'regular' : 'medium'} color={rest ? colors.textSubtle : tone ? tone.fg : colors.text}>{Number(d.date.slice(8))}</AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <View style={{ gap: 10, marginTop: 16 }}>
        {[...days].reverse().map((d) => {
          const meta = STATUS[d.status];
          const first = d.punches.find((p) => p.type === 'in');
          const last = [...d.punches].reverse().find((p) => p.type === 'out');
          return (
            <Card key={d.date} onPress={() => setOpen(d)} style={styles.dayRow}>
              <View style={styles.dateBox}>
                <AppText weight="semibold" style={{ fontSize: 17, lineHeight: 22 }}>{Number(d.date.slice(8))}</AppText>
                <AppText variant="caption" muted>{formatDate(parseDate(d.date), { weekday: 'short' })}</AppText>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                {REST.includes(d.status) ? (
                  <AppText weight="medium" color={colors.textMuted}>{d.holiday ?? tr(meta.label)}</AppText>
                ) : d.status === 'leave' ? (
                  <AppText weight="medium">{d.leave?.name ? tr(d.leave.name) : tr('Leave')}</AppText>
                ) : (
                  <AppText weight="medium">{first ? first.time : '--:--'}  →  {last ? last.time : '--:--'}</AppText>
                )}
                <AppText variant="caption" muted>{d.worked_minutes ? tr('{time} worked', { time: fmt.short(d.worked_minutes) }) : d.shift ?? ' '}</AppText>
              </View>
              <Chip label={tr(meta.label)} tone={meta.tone} />
            </Card>
          );
        })}
      </View>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? fmt.dayLabel(open.date) : ''}>
        {open && (
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
              <Chip label={tr(STATUS[open.status].label)} tone={STATUS[open.status].tone} />
              {open.shift && <Chip label={open.shift} icon="briefcase-outline" />}
            </View>
            {open.punches.length === 0 && <AppText muted style={{ textAlign: 'center' }}>{open.holiday ?? (open.leave ? tr(open.leave.name) : tr('No check-ins on this day.'))}</AppText>}
            {open.punches.map((p, i) => (
              <View key={i} style={{ gap: 4 }}>
              <View style={styles.punch}>
                <Ionicons name={p.type === 'in' ? 'enter-outline' : 'exit-outline'} size={20} color={p.type === 'in' ? colors.green : colors.primary} />
                <AppText weight="medium" style={{ flex: 1 }}>{p.type === 'in' ? tr('Clock in') : tr('Clock out')}{p.site ? ` · ${p.site}` : ''}</AppText>
                <AppText weight="semibold">{p.time}</AppText>
                <Chip label={tr(p.status === 'normal' ? 'On time' : p.status === 'late' ? 'Late' : p.status === 'early' ? 'Early' : p.status)} tone={p.status === 'normal' ? 'green' : 'amber'} />
              </View>
              {p.mode && <AppText variant="caption" muted>{tr('Attendance mode')}: {tr(p.mode === 'office' ? 'Office' : p.mode === 'remote' ? 'Remote' : 'Field')}</AppText>}
              {p.reason && <AppText variant="caption">{tr('Reason')}: {p.reason}</AppText>}
              </View>
            ))}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={[styles.stat, { flex: 1 }]}><AppText weight="semibold">{fmt.short(open.worked_minutes)}</AppText><AppText variant="caption" muted>{tr('Worked')}</AppText></View>
              <View style={[styles.stat, { flex: 1 }]}><AppText weight="semibold">{open.late_minutes}m</AppText><AppText variant="caption" muted>{tr('Late')}</AppText></View>
              <View style={[styles.stat, { flex: 1 }]}><AppText weight="semibold">{open.missing_punches}</AppText><AppText variant="caption" muted>{tr('Missing')}</AppText></View>
            </View>
          </View>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  nav: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' },
  calHead: { width: `${100 / 7}%`, textAlign: 'center', paddingBottom: 6 },
  calCell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 3 },
  calDay: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  dateBox: { width: 48, alignItems: 'center', paddingVertical: 4, borderRadius: 12, backgroundColor: colors.canvas },
  punch: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
});
