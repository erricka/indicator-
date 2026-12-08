import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Card, Chip, Empty, IconTile, Screen } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { tr } from '@/lib/i18n';

type Unit = {
  id: number;
  name: string;
  code: string | null;
  parent_id: number | null;
  head: { id: number; name: string; employee_code: string } | null;
  members_count: number;
};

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

/**
 * Admins: the company structure (departments and units), who heads each one and
 * how many people are in it. Changes are made on the website.
 */
export default function StructureScreen() {
  const units = useQuery({ queryKey: ['departments'], queryFn: () => api<{ data: Unit[] }>('/departments').then((r) => r.data) });
  const rows = inTreeOrder(units.data ?? []);

  return (
    <Screen title={tr('Structure')} back refreshControl={<RefreshControl refreshing={units.isRefetching} onRefresh={() => void units.refetch()} />}>
      <AppText muted style={{ marginBottom: 14 }}>{tr('Departments and units, with who heads each one. Add or change units on the website under Company → Structure.')}</AppText>
      {units.isSuccess && rows.length === 0 && <Empty icon="git-network-outline" title={tr('No departments yet')} />}
      <View style={{ gap: 10 }}>
        {rows.map(({ unit, depth }) => (
          <Card key={unit.id} style={[styles.row, { marginLeft: Math.min(depth, 4) * 18 }]} onPress={unit.head ? () => router.push({ pathname: '/hr/employees/[id]', params: { id: String(unit.head!.id) } }) : undefined}>
            <IconTile icon={depth === 0 ? 'business-outline' : 'git-branch-outline'} tone={depth === 0 ? 'blue' : 'purple'} size={38} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold">{unit.name}</AppText>
              <AppText variant="caption" muted numberOfLines={1}>
                {unit.head ? tr('Head: {name}', { name: unit.head.name }) : tr('No head yet')}
              </AppText>
            </View>
            <Chip label={tr('{n} people', { n: unit.members_count })} />
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
});
