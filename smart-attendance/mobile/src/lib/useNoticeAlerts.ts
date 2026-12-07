import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { api } from '@/lib/api/client';
import { keys } from '@/lib/api/queries';
import type { Notice } from '@/lib/api/types';
import { tr } from '@/lib/i18n';
import { pushRegistered, showOnPhone } from '@/lib/push';
import { secureStorage } from '@/lib/storage/secureStorage';

const LAST_SHOWN = 'khatt.notices.lastShown';
const MAX_ONE_BY_ONE = 3;

/**
 * Every kind of notification (requests, decisions, late alerts, reminders,
 * announcements, HR messages) for staff and managers alike shows on the phone.
 * The server pushes them when Firebase is set up; until then, and as a safety
 * net, the app checks every 30 seconds while it runs and shows new ones itself.
 */
export function useNoticeAlerts(userId: number | undefined) {
  const q = useQuery({
    queryKey: keys.notifications,
    queryFn: () => api<{ data: Notice[]; unread: number }>('/notifications'),
    enabled: userId !== undefined && Platform.OS !== 'web',
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
  });

  useEffect(() => {
    if (!q.data || userId === undefined || Platform.OS === 'web') return;
    const list = q.data.data;
    void (async () => {
      const key = `${LAST_SHOWN}.${userId}`;
      const last = await secureStorage.get(key).catch(() => null);
      const newest = list[0]?.created_at;
      if (!newest) return;
      if (last === null) {
        // First run on this phone: what is already there is not new.
        await secureStorage.set(key, newest).catch(() => undefined);
        return;
      }
      const fresh = list.filter((n) => !n.read && n.created_at > last);
      if (fresh.length === 0) return;
      await secureStorage.set(key, newest).catch(() => undefined);
      if (pushRegistered()) return;   // the server's push already showed them
      if (fresh.length > MAX_ONE_BY_ONE) {
        await showOnPhone(tr('Notifications'), tr('You have {n} new notifications.', { n: fresh.length }), { screen: 'notifications' });
        return;
      }
      for (const n of [...fresh].reverse()) {
        await showOnPhone(tr(n.data.title), tr(n.data.body), { ...n.data, kind: n.kind, notification_id: n.id });
      }
    })().catch(() => undefined);
  }, [q.data, userId]);
}
