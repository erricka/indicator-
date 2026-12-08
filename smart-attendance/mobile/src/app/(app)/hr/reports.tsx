import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Card, Empty, Screen, SectionTitle, Segmented } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import type { PersonRef } from '@/lib/api/types';
import { useAuth } from '@/lib/auth/AuthProvider';
import { showMessage } from '@/lib/dialog';
import { companyToday, fmt, monthKey } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type MonthlyRow = {
  user: PersonRef; present_days: number; late_count: number; absent_days: number; leave_days: number;
  missing_punches: number; worked_minutes: number; attendance_rate: number | null;
};
type Kind = 'monthly' | 'daily';

const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + n, 1));
};

/** Opens a short-lived download link: the phone's browser saves the file. */
async function openDownload(url: string) {
  if (Platform.OS === 'web') {
    window.location.assign(url);
    return;
  }
  await Linking.openURL(url);
}

/**
 * Admins and supervisors: the month's attendance for the people they look after
 * (supervisors see their own units), and the same Excel or CSV file the website gives.
 */
export default function ReportsScreen() {
  const { can } = useAuth();
  const allowed = can('reports.department', 'reports.all');
  const thisMonth = companyToday().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [kind, setKind] = useState<Kind>('monthly');
  const [busy, setBusy] = useState<'xlsx' | 'csv' | null>(null);
  const rows = useQuery({
    queryKey: ['monthly', month],
    enabled: allowed,
    queryFn: () => api<{ data: MonthlyRow[] }>('/reports/monthly', { query: { month } }).then((r) => r.data),
  });
  if (!allowed) return <Redirect href="/" />;

  const download = async (format: 'xlsx' | 'csv') => {
    setBusy(format);
    try {
      const file = await api<{ url: string; name: string }>('/reports/export', { query: { type: kind, format, month, link: 1 } });
      await openDownload(file.url);
    } catch (e) {
      showMessage(tr('Could not download the report'), errorMessage(e) ?? undefined);
    } finally {
      setBusy(null);
    }
  };

  const list = [...(rows.data ?? [])].sort((a, b) => a.user.name.localeCompare(b.user.name));
  const sum = (k: 'present_days' | 'late_count' | 'absent_days' | 'leave_days') => list.reduce((a, r) => a + r[k], 0);

  return (
    <Screen title={tr('Reports')} back refreshControl={<RefreshControl refreshing={rows.isRefetching} onRefresh={() => void rows.refetch()} tintColor={colors.primary} />}>
      <Card style={styles.bar}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} style={styles.step} accessibilityLabel={tr('Previous month')}>
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText weight="semibold">{fmt.month(month)}</AppText>
          <AppText variant="caption" muted>{tr('{n} people', { n: list.length })}</AppText>
        </View>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} style={[styles.step, month >= thisMonth && { opacity: 0.3 }]} accessibilityLabel={tr('Next month')}>
          <Ionicons name="chevron-forward" size={20} color={colors.text} />
        </Pressable>
      </Card>

      <Card style={{ marginTop: 14, gap: 12 }}>
        <AppText weight="semibold">{tr('Download report')}</AppText>
        <Segmented value={kind} onChange={setKind} items={[{ value: 'monthly', label: tr('Monthly summary') }, { value: 'daily', label: tr('Day by day') }]} />
        <AppText variant="caption" muted>
          {kind === 'monthly' ? tr('One row per person: days present, late, absent, leave and hours worked.') : tr('One row per person per day, with check-in and check-out times.')}
        </AppText>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={tr('Download Excel')} icon="download-outline" loading={busy === 'xlsx'} disabled={busy !== null} onPress={() => void download('xlsx')} style={{ flex: 1 }} />
          <Button title="CSV" variant="secondary" loading={busy === 'csv'} disabled={busy !== null} onPress={() => void download('csv')} />
        </View>
      </Card>

      {rows.error && <View style={{ marginTop: 14 }}><Banner text={errorMessage(rows.error) ?? ''} /></View>}
      {list.length > 0 && (
        <View style={styles.totals}>
          {[
            { label: tr('Present'), value: sum('present_days'), color: colors.green },
            { label: tr('Late'), value: sum('late_count'), color: colors.amber },
            { label: tr('Absent'), value: sum('absent_days'), color: colors.red },
            { label: tr('Leave'), value: sum('leave_days'), color: colors.primary },
          ].map((t) => (
            <Card key={t.label} style={styles.total}>
              <AppText weight="bold" color={t.color} style={{ fontSize: 20 }}>{t.value}</AppText>
              <AppText variant="caption" muted numberOfLines={1}>{t.label}</AppText>
            </Card>
          ))}
        </View>
      )}

      <SectionTitle title={tr('People')} />
      {rows.isSuccess && list.length === 0 && <Card><Empty icon="document-text-outline" title={tr('Nothing to show')} body={tr('No one you look after has attendance this month.')} /></Card>}
      <View style={{ gap: 10 }}>
        {list.map((r) => (
          <Card key={r.user.id} style={{ paddingVertical: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppText weight="semibold" numberOfLines={1}>{r.user.name}</AppText>
                <AppText variant="caption" muted numberOfLines={1}>{[r.user.employee_code, r.user.department].filter(Boolean).join(' · ')}</AppText>
              </View>
              {r.attendance_rate !== null && <AppText weight="semibold" color={colors.primary}>{Math.round(r.attendance_rate * 100)}%</AppText>}
            </View>
            <View style={styles.figures}>
              <Figure label={tr('Present')} value={r.present_days} />
              <Figure label={tr('Late')} value={r.late_count} warn={r.late_count > 0} />
              <Figure label={tr('Absent')} value={r.absent_days} warn={r.absent_days > 0} />
              <Figure label={tr('Leave')} value={r.leave_days} />
              <Figure label={tr('Hours')} value={Math.round(r.worked_minutes / 60)} />
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

function Figure({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <AppText weight="semibold" color={warn ? colors.red : colors.text}>{value}</AppText>
      <AppText variant="caption" muted numberOfLines={1}>{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 8 },
  step: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  totals: { flexDirection: 'row', gap: 8, marginTop: 14 },
  total: { flex: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4 },
  figures: { flexDirection: 'row', marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
