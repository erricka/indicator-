import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Banner, Card, Empty, Screen } from '@/components/ui/kit';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { companyToday, fmt } from '@/lib/format';
import { getLang, tr } from '@/lib/i18n';
import { colors } from '@/theme';

export default function HolidaysScreen() {
  const year = Number(companyToday().slice(0, 4));
  const holidays = useQuery({
    queryKey: ['holidays', year],
    queryFn: () => api<{ data: { id: number; name: string; local_name: string | null; date: string }[] }>('/holidays', { query: { year } }),
  });

  return (
    <Screen title={tr('Public Holidays')} back>
      {holidays.isPending && <ActivityIndicator color={colors.primary} />}
      {holidays.error && <Banner text={errorMessage(holidays.error) ?? ''} />}
      {holidays.data?.data.length === 0 && <Empty icon="calendar-outline" title={tr('No public holidays configured.')} />}
      {holidays.data?.data.map((holiday) => (
        <Card key={holiday.id} style={{ gap: 4, marginBottom: 10 }}>
          <AppText weight="semibold">{getLang() === 'km' && holiday.local_name ? holiday.local_name : holiday.name}</AppText>
          <AppText muted>{fmt.dayLabel(holiday.date.slice(0, 10))}</AppText>
        </Card>
      ))}
    </Screen>
  );
}
