import { useCallback, useEffect, useRef, useState } from 'react';

import type { LocationFix } from '@/lib/api/types';
import { tr } from '@/lib/i18n';

import type { LiveLocation, LocationPermission } from './useLiveLocation';

export type { LiveLocation, LocationPermission } from './useLiveLocation';

const WATCHED_FIX_MAX_AGE_MS = 10_000;
const FRESH_FIX_TIMEOUT_MS = 8_000;

function toFix(p: GeolocationPosition): LocationFix {
  return { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy ?? null, mocked: false, timestamp: p.timestamp };
}

function settingsHelp(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) {
    return tr('On iPhone: Settings → Privacy & Security → Location Services → turn it on, then set Safari Websites to “While Using the App”. Come back and tap Try again.');
  }
  if (/Android/.test(ua)) {
    return tr('On Android: turn on Location, then tap the icon next to the web address → Permissions → Location → Allow. Come back and tap Try again.');
  }
  return tr('Allow location for this site in your browser settings, then tap Try again.');
}

/**
 * Browser version of the check-in screen's GPS, using the browser's geolocation
 * directly: high-accuracy readings, and clear errors instead of waiting forever
 * when the phone or the browser blocks location.
 */
export function useLiveLocation(active: boolean): LiveLocation {
  const supported = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const [permission, setPermission] = useState<LocationPermission>(supported ? 'checking' : 'blocked');
  const [fix, setFix] = useState<LocationFix | null>(null);
  const [error, setError] = useState<string | null>(supported ? null : tr('This browser cannot share your location.'));
  const [retry, setRetry] = useState(0);
  const latest = useRef<LocationFix | null>(null);

  const onError = useCallback((e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      setPermission('blocked');
      setError(tr('Location is blocked for this app.'));
    } else if (e.code === e.POSITION_UNAVAILABLE) {
      setError(tr('Your phone could not find your location. Check that Location is on.'));
    } else {
      setError(tr('Still looking for a GPS signal…'));
    }
  }, []);

  useEffect(() => {
    if (!active || !supported) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const next = toFix(p);
        latest.current = next;
        setFix(next);
        setError(null);
        setPermission('granted');
      },
      onError,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active, supported, retry, onError]);

  // Coming back from Settings: try again.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') setRetry((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  /** The browser's permission state, where it says (not every browser does). */
  const refreshPermission = useCallback(async (): Promise<LocationPermission> => {
    if (!supported) return 'blocked';
    try {
      const state = (await navigator.permissions?.query({ name: 'geolocation' }))?.state;
      const next: LocationPermission = state === 'granted' ? 'granted' : state === 'denied' ? 'blocked' : 'undetermined';
      setPermission(next);
      return next;
    } catch {
      return 'undetermined';
    }
  }, [supported]);

  /** Asks the browser for a position, which shows its permission prompt. */
  const requestPermission = useCallback(async (): Promise<LocationPermission> => {
    if (!supported) return 'blocked';
    setError(null);
    const next = await new Promise<LocationPermission>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          latest.current = toFix(p);
          setFix(latest.current);
          resolve('granted');
        },
        (e) => resolve(e.code === e.PERMISSION_DENIED ? 'blocked' : 'granted'),
        { enableHighAccuracy: true, maximumAge: 0, timeout: FRESH_FIX_TIMEOUT_MS },
      );
    });
    setPermission(next);
    setRetry((n) => n + 1);
    return next;
  }, [supported]);

  const getFreshFix = useCallback(async (maxAccuracy = 50) => {
    const previous = latest.current;
    if (previous && previous.accuracy !== null && previous.accuracy <= maxAccuracy && Date.now() - previous.timestamp <= WATCHED_FIX_MAX_AGE_MS) return previous;
    if (!supported) throw new Error(tr('This browser cannot share your location.'));
    const reading = await new Promise<LocationFix | null>((resolve) => {
      navigator.geolocation.getCurrentPosition((p) => resolve(toFix(p)), () => resolve(null), { enableHighAccuracy: true, maximumAge: 0, timeout: FRESH_FIX_TIMEOUT_MS });
    });
    if (reading) {
      latest.current = reading;
      setFix(reading);
      return reading;
    }
    const watched = latest.current;
    if (watched && Date.now() - watched.timestamp < WATCHED_FIX_MAX_AGE_MS) return watched;
    throw new Error(tr('Could not get a GPS fix. Move to an open area and try again.'));
  }, [supported]);

  const retryNow = useCallback(() => setRetry((n) => n + 1), []);

  return {
    permission,
    servicesEnabled: supported,
    fix,
    error,
    requestPermission,
    refreshPermission,
    checkServices: async () => supported,
    getFreshFix,
    openSettings: retryNow,
    enableServices: async () => retryNow(),
    settingsHelp: permission === 'blocked' ? settingsHelp() : undefined,
  };
}
