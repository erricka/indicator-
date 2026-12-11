import { useQuery } from '@tanstack/react-query';
import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { config } from '@/config';

const CHECK_EVERY_MS = 30 * 60_000;

/**
 * Keeps the installed app on the newest code without reinstalling. The app
 * looks for an update each time it starts (downloaded in the background), and
 * again when it comes back to the screen after a while; a downloaded update is
 * switched to the next time the app is opened.
 */
export function useAppUpdates() {
  const { isUpdatePending } = Updates.useUpdates();
  const pending = useRef(false);
  useEffect(() => {
    pending.current = isUpdatePending;
  }, [isUpdatePending]);

  useEffect(() => {
    if (Platform.OS === 'web' || !Updates.isEnabled) return;
    let lastCheck = Date.now();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (pending.current) {
        void Updates.reloadAsync().catch(() => undefined);
        return;
      }
      if (Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      void Updates.checkForUpdateAsync()
        .then((check) => (check.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => undefined);
    });
    return () => sub.remove();
  }, []);
}

/**
 * When the app's native parts change, code updates stop reaching older installs:
 * the server says which version is current and where to download it.
 */
export function useNewInstall(): string | null {
  const q = useQuery({
    queryKey: ['app-latest'],
    enabled: Platform.OS === 'android' && Updates.isEnabled,
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const res = await fetch(`${config.apiUrl}/app/latest`, { headers: { Accept: 'application/json' } });
      return res.ok ? ((await res.json()) as { runtime_version: string | null; android_url: string | null }) : null;
    },
  });
  const latest = Number(q.data?.runtime_version);
  const installed = Number(Updates.runtimeVersion);
  return q.data?.android_url && Number.isFinite(latest) && Number.isFinite(installed) && latest > installed ? q.data.android_url : null;
}
