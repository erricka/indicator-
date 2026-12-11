import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Input, Sheet } from '@/components/ui/kit';
import { useSubstitutes } from '@/lib/api/queries';
import type { Colleague } from '@/lib/api/types';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

/** Pick the colleague who covers while you are away, or none. */
export function SubstituteSheet({ open, onClose, value, onChange }: { open: boolean; onClose: () => void; value: number | null; onChange: (c: Colleague | null) => void }) {
  const people = useSubstitutes(open);
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (people.data ?? []).filter((c) => !needle || `${c.name} ${c.employee_code} ${c.department ?? ''}`.toLowerCase().includes(needle));
  }, [people.data, q]);
  const pick = (c: Colleague | null) => {
    onChange(c);
    setQ('');
    onClose();
  };
  const row = (key: string | number, on: boolean, onPress: () => void, left: React.ReactNode, title: string, caption?: string) => (
    <Pressable key={key} onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 10 }, (pressed || on) && { backgroundColor: colors.primarySoft }]}>
      {left}
      <View style={{ flex: 1 }}>
        <AppText weight="medium" numberOfLines={1}>{title}</AppText>
        {caption ? <AppText variant="caption" muted numberOfLines={1}>{caption}</AppText> : null}
      </View>
      {on && <Ionicons name="checkmark" size={20} color={colors.primary} />}
    </Pressable>
  );

  return (
    <Sheet open={open} onClose={onClose} title={tr('Substitute')}>
      <Input icon="search" value={q} onChangeText={setQ} placeholder={tr('Search by name or ID')} />
      <ScrollView style={{ maxHeight: 380, marginTop: 10 }} keyboardShouldPersistTaps="handled">
        {row('none', value === null, () => pick(null), <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }}><Ionicons name="person-remove-outline" size={18} color={colors.textMuted} /></View>, tr('No substitute'), tr('Send straight for approval'))}
        {shown.map((c) => row(c.id, c.id === value, () => pick(c), <Avatar name={c.name} size={36} />, c.name, [c.position, c.department].filter(Boolean).join(' · ') || c.employee_code))}
        {people.isLoading && <AppText variant="caption" muted style={{ textAlign: 'center', padding: 12 }}>{tr('Loading…')}</AppText>}
      </ScrollView>
    </Sheet>
  );
}
