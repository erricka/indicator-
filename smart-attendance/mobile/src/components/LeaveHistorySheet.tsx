import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Chip, Sheet, type Tone } from '@/components/ui/kit';
import { useLeaveHistory } from '@/lib/api/queries';
import type { LeaveLedgerRow } from '@/lib/api/types';
import { fmt } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

const KIND: Record<LeaveLedgerRow['kind'], { label: string; tone: Tone }> = {
  grant: { label: 'Yearly entitlement', tone: 'green' },
  opening: { label: 'Opening balance', tone: 'gray' },
  opening_use: { label: 'Used before the history started', tone: 'gray' },
  adjustment: { label: 'Adjusted by HR', tone: 'purple' },
  policy: { label: 'Leave type changed', tone: 'purple' },
  use: { label: 'Leave taken', tone: 'amber' },
  return: { label: 'Leave given back', tone: 'blue' },
};

/** Every change to one leave balance, newest first: yearly days, leave taken or given back, HR adjustments. */
export function LeaveHistorySheet({ balanceId, title, onClose }: { balanceId: number | null; title: string; onClose: () => void }) {
  const q = useLeaveHistory(balanceId);
  const h = q.data;
  return (
    <Sheet open={balanceId !== null} onClose={onClose} title={title}>
      {!h ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
      ) : (
        <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
          <View style={styles.totals}>
            {[[tr('Entitled'), h.entitled], [tr('Used'), h.used], [tr('Left'), Math.round((h.entitled - h.used) * 100) / 100]].map(([l, v]) => (
              <View key={l as string} style={styles.total}>
                <AppText variant="caption" muted>{l as string}</AppText>
                <AppText weight="semibold" style={{ fontSize: 18 }}>{v as number}</AppText>
              </View>
            ))}
          </View>
          <View style={{ gap: 8, marginTop: 12 }}>
            {[...h.transactions].reverse().map((t) => {
              const k = KIND[t.kind] ?? { label: t.kind, tone: 'gray' as Tone };
              const sign = t.days > 0 ? '+' : t.days < 0 ? '−' : '';
              return (
                <View key={t.id} style={styles.row}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ alignSelf: 'flex-start' }}><Chip label={tr(k.label)} tone={k.tone} /></View>
                    {t.request && <AppText variant="label" weight="regular">{fmt.range(t.request.start_date, t.request.end_date)}</AppText>}
                    {t.reason && <AppText variant="label" weight="regular">“{t.reason}”</AppText>}
                    <AppText variant="caption" muted>{fmt.ago(t.at)}{t.actor ? ` · ${t.actor.name}` : ''}</AppText>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <AppText weight="semibold" color={t.days > 0 ? colors.green : t.days < 0 ? colors.amber : colors.textMuted}>{sign}{fmt.days(Math.abs(t.days))}</AppText>
                    <AppText variant="caption" muted>{tr('{n} left', { n: t.remaining_after })}</AppText>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  totals: { flexDirection: 'row', gap: 8 },
  total: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
});
