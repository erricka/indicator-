import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Avatar, Banner, Card, Chip, Empty, Input, Screen } from '@/components/ui/kit';
import { errorMessage, useEmployees } from '@/lib/api/queries';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

const ROLE = { admin: { label: 'Admin', tone: 'purple' }, supervisor: { label: 'Supervisor', tone: 'blue' } } as const;

/** People this admin or supervisor looks after, with search. */
export default function EmployeesScreen() {
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim());
  const list = useEmployees(query);
  const people = list.data?.data ?? [];

  return (
    <Screen title={tr('Employees')} back refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}>
      <Input icon="search" value={search} onChangeText={setSearch} placeholder={tr('Search name or employee ID')} autoCapitalize="none" autoCorrect={false} />
      <AppText variant="caption" muted style={{ marginTop: 12, marginBottom: 8 }}>
        {list.data ? tr('{n} people', { n: list.data.meta.total }) : tr('Loading…')}
      </AppText>
      {list.error && <Banner text={errorMessage(list.error) ?? ''} />}
      <View style={{ gap: 10 }}>
        {list.data && people.length === 0 && <Card><Empty icon="search-outline" title={tr('No one found')} body={tr('Try another name or employee ID.')} /></Card>}
        {people.map((p) => {
          const role = p.role === 'staff' ? null : ROLE[p.role];
          return (
            <Card key={p.id} onPress={() => router.push({ pathname: '/hr/employees/[id]', params: { id: String(p.id) } })} style={styles.row}>
              <Avatar name={p.name} size={44} src={p.avatar_url} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <AppText weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>{p.name}</AppText>
                  {role && <Chip label={tr(role.label)} tone={role.tone} />}
                </View>
                <AppText variant="caption" muted numberOfLines={1}>{[p.employee_code, p.position].filter(Boolean).join(' · ')}</AppText>
                {p.department && <AppText variant="caption" muted numberOfLines={1}>{p.department.name}</AppText>}
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 } });
