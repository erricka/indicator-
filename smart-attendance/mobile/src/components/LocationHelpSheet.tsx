import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, Sheet } from '@/components/ui/kit';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

type Guide = { browser: string; steps: string[] };

/** Where this browser keeps its location permission, step by step. */
export function locationGuide(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): Guide {
  const host = typeof window === 'undefined' ? 'this site' : window.location.host;
  if (/iPhone|iPad|iPod/.test(ua)) {
    return {
      browser: tr('iPhone'),
      steps: [
        tr('Open the Settings app → Privacy & Security → Location Services, and turn Location Services on.'),
        tr('In the same list, tap Safari Websites (or your browser) and choose “While Using the App”.'),
        tr('Back in Safari, tap “aA” in the address bar → Website Settings → Location → Allow.'),
        tr('Come back here and tap Try again.'),
      ],
    };
  }
  if (/SamsungBrowser/.test(ua)) {
    return {
      browser: tr('Samsung Internet'),
      steps: [
        tr('Swipe down from the top of the screen and turn on Location.'),
        tr('In Samsung Internet, tap ≡ → Settings → Sites and downloads → Site permissions → Location.'),
        tr('Find {site} and allow it (or remove it from the blocked list).', { site: host }),
        tr('Come back here and tap Try again.'),
      ],
    };
  }
  if (/Android/.test(ua)) {
    return {
      browser: tr('Android Chrome'),
      steps: [
        tr('Swipe down from the top of the screen and turn on Location.'),
        tr('In Chrome, tap the icon left of the web address → Permissions → Location → Allow.'),
        tr('Not there? Tap ⋮ → Settings → Site settings → Location, open {site} and choose Allow.', { site: host }),
        tr('Also check Android Settings → Apps → Chrome → Permissions → Location → Allow.'),
        tr('Come back here and tap Try again.'),
      ],
    };
  }
  if (/Firefox/.test(ua)) {
    return {
      browser: tr('Firefox'),
      steps: [
        tr('Click the icon left of the web address.'),
        tr('Next to “Access your location”, click × to clear “Blocked”.'),
        tr('Tap Try again and choose Allow when Firefox asks.'),
      ],
    };
  }
  if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) {
    return {
      browser: tr('Safari (Mac)'),
      steps: [
        tr('Open Safari → Settings → Websites → Location.'),
        tr('Set {site} to Allow.', { site: host }),
        tr('On the Mac, also check System Settings → Privacy & Security → Location Services → Safari is on.'),
        tr('Come back here and tap Try again.'),
      ],
    };
  }
  return {
    browser: tr('Chrome / Edge'),
    steps: [
      tr('Click the icon left of the web address → Site settings (or Permissions).'),
      tr('Set Location to Allow.'),
      tr('Come back here and tap Try again.'),
    ],
  };
}

/**
 * Browsers cannot open their own settings, so when location is blocked this
 * sheet shows exactly where to allow it, then checks again.
 */
export function LocationHelpSheet({ open, onClose, onRetry }: { open: boolean; onClose: () => void; onRetry: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [stillBlocked, setStillBlocked] = useState(false);
  const guide = locationGuide();
  const retry = async () => {
    setBusy(true);
    try {
      const ok = await onRetry();
      setStillBlocked(!ok);
      if (ok) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => { setStillBlocked(false); onClose(); }} title={tr('Allow location in your browser')}>
      <AppText variant="label" weight="regular" muted style={{ marginBottom: 12 }}>
        {tr('Location is blocked for this site, so you cannot clock in. Allow it in your settings ({browser}):', { browser: guide.browser })}
      </AppText>
      <View style={{ gap: 10 }}>
        {guide.steps.map((step, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <AppText variant="caption" weight="bold" color={colors.primary}>{i + 1}</AppText>
            </View>
            <AppText variant="label" weight="regular" style={{ flex: 1 }}>{step}</AppText>
          </View>
        ))}
      </View>
      {stillBlocked && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 14, padding: 10, borderRadius: 10, backgroundColor: colors.amberSoft }}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.amber} />
          <AppText variant="caption" color={colors.amber} style={{ flex: 1 }}>{tr('Location is still blocked. If you just allowed it, reload the page.')}</AppText>
        </View>
      )}
      <View style={{ gap: 10, marginTop: 16 }}>
        <Button title={tr('Try again')} icon="navigate-outline" loading={busy} onPress={() => void retry()} />
        {stillBlocked && Platform.OS === 'web' && <Button title={tr('Reload page')} variant="secondary" icon="refresh" onPress={() => window.location.reload()} />}
      </View>
    </Sheet>
  );
}
