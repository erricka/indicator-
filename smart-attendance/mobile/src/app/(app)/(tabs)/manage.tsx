import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { PersonDayRow } from '@/components/hr/PersonDayRow';
import { AppText } from '@/components/ui/AppText';
import { Card, Empty, IconTile, Screen, SectionTitle, type IconName, type Tone } from '@/components/ui/kit';
import { HR_PERMISSIONS, useDashboard, useEmployees, usePendingCount } from '@/lib/api/queries';
import { useAuth, useMe } from '@/lib/auth/AuthProvider';
import { companyToday, fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

/**
 * HR home for admins and supervisors: who is in today, what needs a decision,
 * and shortcuts to people, attendance by day and announcements.
 */
export default function ManageScreen() {
  const { tenant } = useMe();
  const { can } = useAuth();
  const isHr = can(...HR_PERMISSIONS);
  const today = companyToday();
  const dash = useDashboard(today, isHr);
  const people = useEmployees('', isHr);
  const pending = usePendingCount(can('requests.approve'));
  if (!isHr) return <Redirect href="/" />;

  const t = dash.data?.totals;
  const expected = t ? Math.max(0, t.active_employees - t.holiday - t.day_off) : 0;
  const rate = t && expected ? Math.min(1, t.attended / expected) : 0;
  const firstIn = (r: { punches: { type: string; time: string }[] }) => r.punches.find((p) => p.type === 'in')?.time ?? '';
  const latest = [...(dash.data?.attendance ?? [])].sort((a, b) => firstIn(b).localeCompare(firstIn(a))).slice(0, 4);
  const missing = (dash.data?.away ?? []).filter((r) => r.status === 'not_yet' || r.status === 'absent').slice(0, 4);

  const stats: { label: string; value: number; filter: string }[] = [
    { label: tr('Late'), value: t?.late ?? 0, filter: 'late' },
    { label: tr('On leave'), value: t?.on_leave ?? 0, filter: 'leave' },
    { label: tr('Absent'), value: t?.absent ?? 0, filter: 'absent' },
    { label: tr('Not yet'), value: t?.not_yet ?? 0, filter: 'not_yet' },
  ];
  const tiles: { icon: IconName; tone: Tone; title: string; caption: string; to: string; badge?: number; show?: boolean }[] = [
    { icon: 'checkmark-done-outline', tone: 'green', title: tr('Approvals'), caption: pending ? tr('{n} waiting', { n: pending }) : tr('All caught up'), to: '/team', badge: pending, show: can('requests.approve') },
    { icon: 'calendar-outline', tone: 'blue', title: tr('Attendance'), caption: tr('Day by day'), to: '/hr/attendance' },
    { icon: 'document-text-outline', tone: 'orange', title: tr('Reports'), caption: tr('Download Excel'), to: '/hr/reports', show: can('reports.department', 'reports.all') },
    { icon: 'people-outline', tone: 'purple', title: tr('Employees'), caption: people.data ? tr('{n} people', { n: people.data.meta.total }) : '…', to: '/hr/employees' },
    { icon: 'git-network-outline', tone: 'blue', title: tr('Structure'), caption: tr('Departments and heads'), to: '/hr/structure', show: can('settings.manage') },
    { icon: 'megaphone-outline', tone: 'orange', title: tr('Announce'), caption: tr('Message everyone'), to: '/hr/announce', show: can('settings.manage') },
  ];
  const openDay = (filter?: string) => router.push({ pathname: '/hr/attendance', params: filter ? { filter } : {} });

  return (
    <Screen tabBar refreshControl={<RefreshControl refreshing={dash.isRefetching} onRefresh={() => void dash.refetch()} tintColor={colors.primary} />}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <AppText variant="label" muted weight="regular">{fmt.dayLabel(today)}</AppText>
          <AppText variant="heading">{tr('Team today')}</AppText>
        </View>
        <View style={styles.live}><View style={styles.liveDot} /><AppText variant="caption" weight="medium" color={colors.green}>{tr('Live')}</AppText></View>
      </View>

      <Pressable onPress={() => openDay()} style={({ pressed }) => [styles.hero, pressed && { opacity: 0.92 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <AppText color="#fff" weight="bold" style={{ fontSize: 40, lineHeight: 46 }}>{t?.attended ?? '–'}</AppText>
          <AppText color="rgba(255,255,255,0.8)" style={{ marginBottom: 8 }}>{tr('of {n} checked in', { n: expected })}</AppText>
          <View style={{ flex: 1 }} />
          <AppText color="#fff" weight="semibold" style={{ marginBottom: 8 }}>{Math.round(rate * 100)}%</AppText>
        </View>
        <View style={styles.track}><View style={[styles.fill, { width: `${rate * 100}%` }]} /></View>
        <View style={styles.stats}>
          {stats.map((s) => (
            <Pressable key={s.filter} onPress={() => openDay(s.filter)} style={styles.stat} hitSlop={4}>
              <AppText color="#fff" weight="semibold" style={{ fontSize: 18 }}>{s.value}</AppText>
              <AppText variant="caption" color="rgba(255,255,255,0.78)" numberOfLines={1}>{s.label}</AppText>
            </Pressable>
          ))}
        </View>
        <AppText variant="caption" color="rgba(255,255,255,0.7)" style={{ marginTop: 10 }}>{tenant.name}</AppText>
      </Pressable>

      <View style={styles.grid}>
        {tiles.filter((x) => x.show !== false).map((x) => (
          <Card key={x.to} onPress={() => router.push(x.to as never)} style={styles.tile}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <IconTile icon={x.icon} tone={x.tone} size={40} />
              {!!x.badge && <View style={styles.badge}><AppText color="#fff" weight="semibold" variant="caption">{x.badge}</AppText></View>}
            </View>
            <AppText weight="semibold" style={{ marginTop: 10 }}>{x.title}</AppText>
            <AppText variant="caption" muted numberOfLines={1}>{x.caption}</AppText>
          </Card>
        ))}
      </View>

      <SectionTitle title={tr('Not checked in')} action={tr('See all')} onAction={() => openDay('not_yet')} />
      {missing.length === 0 ? (
        <Card><Empty icon="happy-outline" title={tr('Everyone is accounted for')} body={tr('People who should be at work but have not checked in show up here.')} /></Card>
      ) : (
        <View style={{ gap: 10 }}>{missing.map((r) => <PersonDayRow key={r.user.id} row={r} />)}</View>
      )}

      <SectionTitle title={tr('Latest check-ins')} action={tr('See all')} onAction={() => openDay('in')} />
      {latest.length === 0 ? (
        <Card><Empty icon="finger-print-outline" title={tr('No check-ins yet')} body={tr('Check-ins appear here as people arrive.')} /></Card>
      ) : (
        <View style={{ gap: 10 }}>{latest.map((r) => <PersonDayRow key={r.user.id} row={r} />)}</View>
      )}
      <Pressable onPress={() => openDay()} style={styles.more}>
        <AppText weight="medium" color={colors.primary}>{tr('Open full attendance')}</AppText>
        <Ionicons name="arrow-forward" size={16} color={colors.primary} />
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: colors.greenSoft },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green },
  hero: { marginTop: 16, borderRadius: 24, padding: 18, backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: '#fff' },
  stats: { flexDirection: 'row', marginTop: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', paddingVertical: 10 },
  stat: { flex: 1, alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  tile: { width: '48%', flexGrow: 1, paddingVertical: 14 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16, paddingVertical: 10 },
});
