import { Alert, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Card, Chip } from '@/components/ui/kit';
import { REQUEST_TONE, fmt } from '@/lib/format';
import type { RequestStatus } from '@/lib/api/types';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

/** One request in a list: title, details, status and the reply from the approver. */
export function RequestRow({ title, detail, reason, status, approver, decidedBy, note, createdAt, accent, onCancel }: {
  title: string; detail: string; reason: string; status: RequestStatus; approver?: string | null; decidedBy?: string | null; note?: string | null;
  createdAt: string; accent?: string | null; onCancel?: () => void;
}) {
  return (
    <Card style={{ gap: 6 }} onPress={onCancel && status === 'pending' ? () => Alert.alert(tr('Cancel this request?'), title, [{ text: tr('Keep'), style: 'cancel' }, { text: tr('Cancel request'), style: 'destructive', onPress: onCancel }]) : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {accent && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: accent }} />}
        <AppText weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{title}</AppText>
        <Chip label={tr(status[0].toUpperCase() + status.slice(1))} tone={REQUEST_TONE[status]} />
      </View>
      <AppText variant="label" weight="regular">{detail}</AppText>
      <AppText variant="caption" muted numberOfLines={2}>“{reason}” · {fmt.ago(createdAt)}</AppText>
      {(note || decidedBy || (status === 'pending' && approver)) && (
        <View style={{ marginTop: 4, padding: 10, borderRadius: 10, backgroundColor: colors.canvas }}>
          <AppText variant="caption" muted>
            {status === 'pending' ? tr('Waiting for {name}', { name: approver ?? tr('HR') }) : tr(status === 'approved' ? 'Approved by {name}' : status === 'rejected' ? 'Rejected by {name}' : 'Cancelled by {name}', { name: decidedBy ?? tr('HR') })}
            {note ? `: “${note}”` : ''}
          </AppText>
        </View>
      )}
    </Card>
  );
}
