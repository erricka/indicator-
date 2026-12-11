import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, Card, Chip, Empty, IconTile, Screen } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthProvider';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type Unit = {
  id: number;
  name: string;
  code: string | null;
  parent_id: number | null;
  head: { id: number; name: string; employee_code: string } | null;
  members_count: number;
};
type Person = { id: number; name: string; employee_code: string; role: 'admin' | 'supervisor' | 'staff'; position: string | null; department_id: number | null };

/** Units in tree order, each with its depth (the company at the top). */
function inTreeOrder(units: Unit[]): { unit: Unit; depth: number }[] {
  const ids = new Set(units.map((u) => u.id));
  const out: { unit: Unit; depth: number }[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const u of units.filter((x) => (parent === null ? x.parent_id === null || !ids.has(x.parent_id) : x.parent_id === parent))) {
      out.push({ unit: u, depth });
      walk(u.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const openPerson = (id: number) => router.push({ pathname: '/hr/employees/[id]', params: { id: String(id) } });

function PersonRow({ p }: { p: Person }) {
  return (
    <Pressable onPress={() => openPerson(p.id)} style={styles.person}>
      <View style={{ flex: 1 }}>
        <AppText weight="semibold" numberOfLines={1}>{p.name}</AppText>
        <AppText variant="caption" muted numberOfLines={1}>{p.position ?? p.employee_code}</AppText>
      </View>
      {p.role !== 'staff' && <Chip label={tr(p.role === 'admin' ? 'Admin' : 'Supervisor')} tone={p.role === 'admin' ? 'blue' : 'green'} />}
    </Pressable>
  );
}

/**
 * Admins: the company structure (departments and units), who heads each one and
 * who is in it, from the same staff records as the Employees list. Admins add,
 * edit and delete units here too.
 */
export default function StructureScreen() {
  const units = useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Unit[] }>('/departments').then((r) => r.data) });
  const people = useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ data: Person[] }>('/employees?per_page=200').then((r) => r.data) });
  const [open, setOpen] = useState<number | null>(null);
  const all = units.data ?? [];
  const rows = inTreeOrder(all);
  const members = (id: number) => (people.data ?? []).filter((p) => p.department_id === id);
  const total = (id: number): number => members(id).length + all.filter((u) => u.parent_id === id).reduce((a, u) => a + total(u.id), 0);
  const unplaced = (people.data ?? []).filter((p) => p.department_id === null);
  const refresh = () => void Promise.all([units.refetch(), people.refetch()]);
  const { can } = useAuth();
  const canEdit = can('settings.manage');
  const editUnit = (params: { id?: string; parent?: string }) => router.push({ pathname: '/hr/unit' as never, params } as never);

  return (
    <Screen title={tr('Structure')} back refreshControl={<RefreshControl refreshing={units.isRefetching || people.isRefetching} onRefresh={refresh} />}>
      <AppText muted style={{ marginBottom: 14 }}>
        {tr('Departments and units, with who heads each one.')} {tr('Tap a unit to see who is in it.')}
      </AppText>
      {canEdit && <Button title={tr('Add unit')} icon="add" variant="secondary" onPress={() => editUnit({ parent: rows[0] ? String(rows[0].unit.id) : undefined })} style={{ marginBottom: 14 }} />}
      {units.isSuccess && rows.length === 0 && <Empty icon="git-network-outline" title={tr('No departments yet')} />}
      <View style={{ gap: 10 }}>
        {rows.map(({ unit, depth }) => {
          const here = members(unit.id);
          const all = total(unit.id);
          const shown = open === unit.id;
          return (
            <Card key={unit.id} style={{ marginLeft: Math.min(depth, 4) * 18, paddingVertical: 12 }} onPress={() => setOpen(shown ? null : unit.id)}>
              <View style={styles.row}>
                <IconTile icon={depth === 0 ? 'business-outline' : 'git-branch-outline'} tone={depth === 0 ? 'blue' : 'purple'} size={38} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="semibold">{unit.name}</AppText>
                  <AppText variant="caption" muted numberOfLines={1}>
                    {unit.head ? tr('Head: {name}', { name: unit.head.name }) : tr('No head yet')}
                  </AppText>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Chip label={tr('{n} people', { n: here.length })} />
                  {all !== here.length && <AppText variant="caption" muted>{tr('{n} with sub-units', { n: all })}</AppText>}
                </View>
              </View>
              {shown && (
                <View style={styles.people}>
                  {here.length === 0 && <AppText variant="caption" muted>{tr('Nobody in this unit itself.')}</AppText>}
                  {here.map((p) => <PersonRow key={p.id} p={p} />)}
                  {canEdit && (
                    <View style={styles.actions}>
                      <Button title={tr('Edit')} icon="create-outline" size="sm" variant="secondary" onPress={() => editUnit({ id: String(unit.id) })} style={{ flex: 1 }} />
                      <Button title={tr('Add sub-unit')} icon="add" size="sm" variant="secondary" onPress={() => editUnit({ parent: String(unit.id) })} style={{ flex: 1 }} />
                    </View>
                  )}
                </View>
              )}
            </Card>
          );
        })}
      </View>
      {unplaced.length > 0 && (
        <Card style={[styles.warn, { marginTop: 18 }]}>
          <AppText weight="semibold">{tr('Not in any unit ({n})', { n: unplaced.length })}</AppText>
          <AppText variant="caption" muted style={{ marginTop: 2 }}>{tr('No supervisor sees these people. Give each one a department on the website.')}</AppText>
          <View style={styles.people}>{unplaced.map((p) => <PersonRow key={p.id} p={p} />)}</View>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  people: { marginTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  warn: { borderWidth: 1, borderColor: '#F2C46D' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
});
