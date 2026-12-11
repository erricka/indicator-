import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, TONE } from '@/components/ui/kit';
import { tr } from '@/lib/i18n';
import { alertPermission, allowAlerts, pushProblem, registerForPush, showOnPhone, type AlertPermission } from '@/lib/push';

// "Later" hides the card until the app is opened again.
let hiddenUntilRestart = false;

/**
 * "Turn on notifications": shown while the phone does not let the app show
 * notifications. One tap asks the phone, or opens the app's settings once the
 * phone has stopped asking; when it is on, the phone is connected to the server.
 */
export function AllowAlertsCard() {
  const [permission, setPermission] = useState<AlertPermission | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(hiddenUntilRestart);
  // Allowed, but this browser could not connect to the server: why, with a retry.
  const [problem, setProblem] = useState<string | null>(null);

  const apply = useCallback((now: AlertPermission) => {
    setPermission((before) => {
      // Turned on in the phone's settings: connect to the server now.
      if (now === 'granted' && before !== null && before !== 'granted') registerForPush().catch(() => undefined);
      return now;
    });
  }, []);

  useEffect(() => {
    const check = () => alertPermission().catch((): AlertPermission => 'unsupported').then((now) => {
      apply(now);
      // Browsers report why they could not connect; the installed app connects at sign-in.
      if (now === 'granted' && Platform.OS === 'web') void registerForPush().catch(() => null).then(() => setProblem(pushProblem()));
    });
    void check();
    const sub = AppState.addEventListener('change', (next) => next === 'active' && void check());
    return () => sub.remove();
  }, [apply]);

  const failed = permission === 'granted' && problem !== null;
  if (hidden || permission === null || (permission === 'granted' && !failed) || permission === 'unsupported') return null;
  const web = Platform.OS === 'web';
  const turnOn = async () => {
    setBusy(true);
    try {
      setPermission(await allowAlerts());
      setProblem(pushProblem());
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Ionicons name="notifications-outline" size={22} color={TONE.amber.fg} />
        <View style={{ flex: 1 }}>
          <AppText weight="semibold" color={TONE.amber.fg}>{failed ? tr('Notifications could not connect') : tr('Turn on notifications')}</AppText>
          <AppText variant="caption" color={TONE.amber.fg}>
            {failed
              ? `${tr('Notifications are allowed, but this device could not connect to the server.')} (${problem})`
              : permission === 'install'
              ? tr('On iPhone, tap Share, then Add to Home Screen, and open KHCOLO Atten from your Home Screen to get notifications.')
              : permission === 'blocked' && web
                ? tr('Notifications are blocked for this site. Tap the lock icon next to the address, open Notifications and choose Allow.')
                : permission === 'blocked'
                  ? tr('Notifications are off for this app. Tap below, open Notifications and turn them on.')
                  : tr('Get leave decisions, approvals, reminders and announcements on your phone screen.')}
          </AppText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
        {/* A browser cannot open its own settings, and an iPhone needs the Home Screen first. */}
        {permission === 'install' || (permission === 'blocked' && web)
          ? <View style={{ flex: 1 }} />
          : <Button title={failed ? tr('Try again') : permission === 'blocked' ? tr('Open settings') : tr('Allow notifications')} icon="notifications" size="sm" loading={busy} onPress={() => void turnOn()} style={{ flex: 1 }} />}
        <Pressable onPress={() => { hiddenUntilRestart = true; setHidden(true); }} hitSlop={8}>
          <AppText variant="label" weight="medium" color={TONE.amber.fg}>{tr('Later')}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Browsers only: once notifications are allowed, shows one from this device itself.
 * If nothing appears, the phone (not the app) is hiding this browser's notifications.
 */
export function TestAlertLink() {
  const [allowed, setAllowed] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    void alertPermission().then((now) => setAllowed(now === 'granted')).catch(() => undefined);
  }, []);
  if (!allowed) return null;
  const test = async () => {
    await showOnPhone(tr('Test notification'), tr('If you can see this, notifications work on this device.'), {});
    setSent(true);
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <Pressable onPress={() => void test()} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="notifications-outline" size={16} color={TONE.blue.fg} />
        <AppText variant="label" weight="medium" color={TONE.blue.fg}>{tr('Not seeing pop-ups? Show a test notification')}</AppText>
      </Pressable>
      {sent && (
        <AppText variant="caption" muted style={{ marginTop: 4 }}>
          {tr('Sent. If nothing appeared, notifications are off for this browser in your phone settings (Settings, Apps, your browser, Notifications).')}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: 14, borderRadius: 14, backgroundColor: TONE.amber.bg, marginBottom: 12 },
});
