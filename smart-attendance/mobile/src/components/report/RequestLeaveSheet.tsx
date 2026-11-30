import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Button, HeaderButton, Segmented } from '@/components/ui/primitives';
import type { LeaveBalance, LeaveType, NewLeaveRequest, WorkShift } from '@/lib/api/types';
import { describeError } from '@/lib/attendance/AttendanceProvider';
import { addDays, formatLongDate, formatMonthLong, fromDateKey, startOfWeek, toDateKey } from '@/lib/time';
import { colors, font, radius } from '@/theme';

export const LEAVE_LABEL: Record<LeaveType, string> = { annual: 'Annual leave', sick: 'Sick leave', unpaid: 'Unpaid leave' };
const TYPES: { value: LeaveType; label: string }[] = [
  { value: 'annual', label: 'Annual' },
  { value: 'sick', label: 'Sick' },
  { value: 'unpaid', label: 'Unpaid' },
];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (req: NewLeaveRequest) => Promise<unknown>;
  todayKey: string;
  shift: WorkShift;
  balances: LeaveBalance[];
  /** Days already requested and still pending, per type. */
  pendingDays: Partial<Record<LeaveType, number>>;
};

/** Leave request form: type, a tap-tap date range on a month calendar, and an optional reason. */
export function RequestLeaveSheet({ visible, onClose, onSubmit, todayKey, shift, balances, pendingDays }: Props) {
  const insets = useSafeAreaInsets();
  const [type, setType] = useState<LeaveType>('annual');
  const [month, setMonth] = useState(() => {
    const t = fromDateKey(todayKey);
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cells = useMemo(() => {
    const first = startOfWeek(month);
    return Array.from({ length: 42 }, (_, i) => addDays(first, i)).filter(
      (d, i) => i < 35 || d.getMonth() === month.getMonth(),
    );
  }, [month]);

  const workingDays = useMemo(() => {
    if (!from) return 0;
    let n = 0;
    for (let d = fromDateKey(from); toDateKey(d) <= (to ?? from); d = addDays(d, 1)) {
      if (shift.workDays.includes(d.getDay())) n++;
    }
    return n;
  }, [from, to, shift]);

  const balance = balances.find((b) => b.type === type);
  const left = balance ? balance.totalDays - balance.usedDays - (pendingDays[type] ?? 0) : null;

  const pick = (key: string) => {
    setError(null);
    if (!from || to || key < from) {
      setFrom(key);
      setTo(null);
    } else {
      setTo(key);
    }
  };

  const reset = () => {
    setFrom(null);
    setTo(null);
    setReason('');
    setError(null);
  };

  const submit = async () => {
    if (!from) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ type, from, to: to ?? from, reason: reason.trim() || undefined });
      reset();
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const thisMonth = fromDateKey(todayKey);
  const atCurrentMonth = month.getFullYear() === thisMonth.getFullYear() && month.getMonth() === thisMonth.getMonth();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} accessibilityViewIsModal>
            <View style={styles.head}>
              <AppText variant="heading">Request leave</AppText>
              <HeaderButton icon="close" label="Close" onPress={onClose} size={40} color={colors.ink} />
            </View>
            <ScrollView contentContainerStyle={{ gap: 16 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Segmented options={TYPES} value={type} onChange={setType} disabled={busy} />

              <View style={styles.calendar}>
                <View style={styles.monthRow}>
                  <Pressable
                    onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                    disabled={atCurrentMonth}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: atCurrentMonth }}
                    accessibilityLabel="Previous month"
                    hitSlop={8}
                    style={[styles.monthBtn, atCurrentMonth && { opacity: 0.3 }]}>
                    <Ionicons name="chevron-back" size={18} color={colors.text} />
                  </Pressable>
                  <AppText variant="body" weight="bold" style={{ fontSize: 16 }}>
                    {formatMonthLong(month)}
                  </AppText>
                  <Pressable
                    onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                    accessibilityRole="button"
                    accessibilityLabel="Next month"
                    hitSlop={8}
                    style={styles.monthBtn}>
                    <Ionicons name="chevron-forward" size={18} color={colors.text} />
                  </Pressable>
                </View>
                <View style={styles.grid}>
                  {WEEKDAYS.map((w, i) => (
                    <View key={`h${i}`} style={styles.cell}>
                      <AppText variant="caption" weight="semibold" muted>
                        {w}
                      </AppText>
                    </View>
                  ))}
                  {cells.map((d) => {
                    const key = toDateKey(d);
                    const inMonth = d.getMonth() === month.getMonth();
                    const past = key < todayKey;
                    const isEnd = key === from || key === to;
                    const inRange = from && to && key > from && key < to;
                    const workday = shift.workDays.includes(d.getDay());
                    return (
                      <Pressable
                        key={key}
                        disabled={past || !inMonth}
                        onPress={() => pick(key)}
                        accessibilityRole="button"
                        accessibilityLabel={formatLongDate(d)}
                        accessibilityState={{ selected: !!isEnd || !!inRange, disabled: past || !inMonth }}
                        style={[styles.cell, inRange && styles.inRange]}>
                        <View style={[styles.day, isEnd && styles.dayEnd]}>
                          <AppText
                            variant="label"
                            weight={isEnd ? 'bold' : 'medium'}
                            color={isEnd ? '#fff' : !inMonth || past ? colors.textSubtle : workday ? colors.text : colors.textMuted}>
                            {inMonth ? d.getDate() : ''}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.summary}>
                <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <AppText variant="body" weight="bold">
                    {from
                      ? `${formatLongDate(fromDateKey(from))}${to && to !== from ? ` – ${formatLongDate(fromDateKey(to))}` : ''}`
                      : 'Tap a start date, then an end date'}
                  </AppText>
                  <AppText variant="label" weight="regular" muted>
                    {from ? `${workingDays} working day${workingDays === 1 ? '' : 's'}` : 'Weekends are not counted'}
                    {left != null ? ` · ${left} ${LEAVE_LABEL[type].toLowerCase()} days left` : ''}
                  </AppText>
                </View>
              </View>

              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Reason (optional)"
                placeholderTextColor={colors.textSubtle}
                multiline
                maxLength={300}
                accessibilityLabel="Reason"
                style={styles.reason}
              />

              {error ? (
                <View style={styles.error} accessibilityRole="alert">
                  <Ionicons name="alert-circle" size={20} color={colors.red} />
                  <AppText variant="label" weight="semibold" color={colors.red} style={{ flex: 1 }}>
                    {error}
                  </AppText>
                </View>
              ) : null}

              <Button
                title="Send request"
                iconRight="arrow-forward"
                onPress={submit}
                loading={busy}
                disabled={!from || workingDays === 0}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(14,15,19,0.45)', justifyContent: 'flex-end' },
  sheetWrap: { maxHeight: '92%' },
  sheet: {
    backgroundColor: colors.sheet,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: 14,
    paddingTop: 16,
    gap: 14,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendar: { backgroundColor: colors.card, borderRadius: 24, padding: 12, gap: 8 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 42, alignItems: 'center', justifyContent: 'center' },
  inRange: { backgroundColor: colors.primarySoft },
  day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dayEnd: { backgroundColor: colors.primary },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.inner,
    padding: 14,
  },
  reason: {
    minHeight: 80,
    backgroundColor: colors.card,
    borderRadius: radius.inner,
    padding: 14,
    paddingTop: 14,
    fontFamily: font.medium,
    fontSize: 15.5,
    color: colors.text,
    textAlignVertical: 'top',
  },
  error: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.redSoft, padding: 12, borderRadius: radius.inner },
});
