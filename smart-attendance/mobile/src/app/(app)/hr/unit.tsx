import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Field, Input, Screen, SelectBox, Sheet } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { useAuth } from '@/lib/auth/AuthProvider';
import { confirmAction } from '@/lib/dialog';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type Unit = { id: number; name: string; code: string | null; kind: string | null; parent_id: number | null; head: { id: number; name: string } | null; members_count: number };
type Person = { id: number; name: string; employee_code: string; role: 'admin' | 'supervisor' | 'staff' };
type Kind = 'branch' | 'department' | 'team' | 'unit';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'branch', label: 'Branch' },
  { value: 'department', label: 'Department' },
  { value: 'team', label: 'Team' },
  { value: 'unit', label: 'Unit' },
];

/** Admins: add, rename, move or delete a branch, department, team or unit. */
export default function UnitScreen() {
  const { id, parent } = useLocalSearchParams<{ id?: string; parent?: string }>();
  const { can } = useAuth();
  const units = useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Unit[] }>('/departments').then((r) => r.data) });
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Person[] }>('/employees?per_page=200').then((r) => r.data) });
  if (!can('settings.manage')) return <Redirect href="/" />;
  const unit = id ? units.data?.find((u) => u.id === Number(id)) : undefined;
  if (id && !unit) return <Screen title={tr('Edit unit')} back>{units.error ? <Banner text={errorMessage(units.error) ?? ''} /> : null}</Screen>;
  return <UnitForm key={unit?.id ?? 'new'} unit={unit} parent={parent ? Number(parent) : null} all={units.data ?? []} people={people.data ?? []} />;
}

function UnitForm({ unit, parent, all, people }: { unit?: Unit; parent: number | null; all: Unit[]; people: Person[] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => unit
    ? { name: unit.name, code: unit.code ?? '', kind: (KINDS.some((k) => k.value === unit.kind) ? unit.kind : 'unit') as Kind, parent_id: unit.parent_id, head_user_id: unit.head?.id ?? null }
    : { name: '', code: '', kind: 'department' as Kind, parent_id: parent, head_user_id: null as number | null });
  const [picking, setPicking] = useState<'parent' | 'head' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const below = (uid: number): number[] => all.filter((u) => u.parent_id === uid).flatMap((u) => [u.id, ...below(u.id)]);
  const blocked = unit ? [unit.id, ...below(unit.id)] : [];
  const parents = all.filter((u) => !blocked.includes(u.id));
  const heads = people.filter((p) => p.role !== 'staff');
  const nameOf = (uid: number | null) => all.find((u) => u.id === uid)?.name ?? null;
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['departments'] });
    void qc.invalidateQueries({ queryKey: ['employees'] });
    router.back();
  };

  const save = async () => {
    if (!form.name.trim()) return setError(tr('Enter a name.'));
    setBusy(true);
    setError(null);
    try {
      const body = { name: form.name.trim(), code: form.code.trim() || null, kind: form.kind, parent_id: form.parent_id, head_user_id: form.head_user_id };
      await api(unit ? `/departments/${unit.id}` : '/departments', { method: unit ? 'PATCH' : 'POST', body });
      done();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!unit) return;
    const subUnits = all.filter((u) => u.parent_id === unit.id).length;
    const target = nameOf(unit.parent_id) ?? tr('no unit');
    const body = unit.members_count + subUnits === 0
      ? tr('Nobody is in this unit and it has no sub-units. It is removed from the structure.')
      : tr('{people} people and {units} sub-units move to {target}. Nobody loses their account or attendance.', { people: unit.members_count, units: subUnits, target });
    confirmAction(tr('Delete {name}?', { name: unit.name }), body, tr('Delete'), () => {
      setBusy(true);
      api(`/departments/${unit.id}`, { method: 'DELETE' }).then(done, (e) => setError(errorMessage(e))).finally(() => setBusy(false));
    }, true);
  };

  return (
    <Screen
      title={unit ? tr('Edit unit') : tr('Add unit')}
      back
      right={unit ? <Pressable onPress={remove} disabled={busy} hitSlop={8} accessibilityLabel={tr('Delete unit')}><Ionicons name="trash-outline" size={22} color={colors.red} /></Pressable> : undefined}
      footer={<Button title={tr('Save')} icon="checkmark" loading={busy} onPress={() => void save()} />}>
      <View style={{ gap: 14, marginTop: 4 }}>
        <Field label={tr('Name')}>
          <Input value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder={tr('Sales & Marketing')} />
        </Field>
        <Field label={tr('Code')} hint={tr('Optional.')}>
          <Input value={form.code} onChangeText={(v) => setForm({ ...form, code: v })} placeholder="SAL" autoCapitalize="characters" autoCorrect={false} />
        </Field>
        <Field label={tr('Type')}>
          <View style={styles.kinds}>
            {KINDS.map((k) => <Button key={k.value} title={tr(k.label)} size="sm" variant={form.kind === k.value ? 'primary' : 'secondary'} onPress={() => setForm({ ...form, kind: k.value })} />)}
          </View>
        </Field>
        <Field label={tr('Part of')}>
          <SelectBox value={nameOf(form.parent_id) ?? tr('— Top level —')} placeholder={tr('— Top level —')} icon="git-network-outline" onPress={() => setPicking('parent')} />
        </Field>
        <Field label={tr('Head (approver)')} hint={tr('Only supervisors and admins can head a unit.')}>
          <SelectBox value={heads.find((p) => p.id === form.head_user_id)?.name ?? null} placeholder={tr('No head')} icon="person-outline" onPress={() => setPicking('head')} />
        </Field>
        {error && <Banner text={error} />}
        {unit && <Button title={tr('Delete unit')} icon="trash-outline" variant="secondary" disabled={busy} onPress={remove} style={{ marginTop: 8, marginBottom: 24 }} />}
      </View>

      <Sheet open={picking !== null} onClose={() => setPicking(null)} title={picking === 'head' ? tr('Head (approver)') : tr('Part of')}>
        {(picking === 'head'
          ? [{ id: null as number | null, label: tr('No head') }, ...heads.map((p) => ({ id: p.id as number | null, label: `${p.name} · ${tr(p.role === 'admin' ? 'Admin' : 'Supervisor')}` }))]
          : [{ id: null as number | null, label: tr('— Top level —') }, ...parents.map((u) => ({ id: u.id as number | null, label: u.name }))]
        ).map((o) => {
          const on = (picking === 'head' ? form.head_user_id : form.parent_id) === o.id;
          return (
            <Pressable
              key={String(o.id)}
              style={styles.option}
              onPress={() => {
                setForm(picking === 'head' ? { ...form, head_user_id: o.id } : { ...form, parent_id: o.id });
                setPicking(null);
              }}>
              <AppText style={{ flex: 1 }} weight={on ? 'semibold' : 'regular'}>{o.label}</AppText>
              {on && <Ionicons name="checkmark" size={20} color={colors.primary} />}
            </Pressable>
          );
        })}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
