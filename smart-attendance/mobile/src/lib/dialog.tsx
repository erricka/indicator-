import { useSyncExternalStore } from 'react';
import { Alert, Platform, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, Sheet } from '@/components/ui/kit';
import { tr } from '@/lib/i18n';

/**
 * Alerts and confirmations that also work in a browser. React Native's
 * `Alert` does nothing on the web, so there the same dialog is shown as a
 * bottom sheet by <DialogHost />, which the root layout mounts once.
 */
type Dialog = { title: string; body?: string; ok?: string; destructive?: boolean; onOk?: () => void; cancel?: boolean };

let current: Dialog | null = null;
const listeners = new Set<() => void>();
const set = (d: Dialog | null) => {
  current = d;
  listeners.forEach((l) => l());
};

function show(d: Dialog) {
  if (Platform.OS !== 'web') {
    const buttons = d.cancel
      ? [{ text: tr('Cancel'), style: 'cancel' as const }, { text: d.ok ?? tr('OK'), style: d.destructive ? ('destructive' as const) : ('default' as const), onPress: d.onOk }]
      : [{ text: d.ok ?? tr('OK'), onPress: d.onOk }];
    Alert.alert(d.title, d.body, buttons);
    return;
  }
  set(d);
}

/** A message with a single OK button. */
export const showMessage = (title: string, body?: string) => show({ title, body });

/** Ask before doing something; `onOk` runs only if the person agrees. */
export const confirmAction = (title: string, body: string, ok: string, onOk: () => void, destructive = false) =>
  show({ title, body, ok, onOk, destructive, cancel: true });

export function DialogHost() {
  const d = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current, () => current);
  const close = () => set(null);
  return (
    <Sheet open={!!d} onClose={close} title={d?.title}>
      {d && (
        <View style={{ gap: 16 }}>
          {!!d.body && <AppText muted>{d.body}</AppText>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {d.cancel && <Button title={tr('Cancel')} variant="secondary" onPress={close} style={{ flex: 1 }} />}
            <Button
              title={d.ok ?? tr('OK')}
              variant={d.destructive ? 'danger' : 'primary'}
              onPress={() => {
                close();
                d.onOk?.();
              }}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      )}
    </Sheet>
  );
}
