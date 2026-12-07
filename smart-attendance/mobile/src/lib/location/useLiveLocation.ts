import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import type { LocationFix } from '@/lib/api/types';

export type LocationPermission = 'checking' | 'undetermined' | 'granted' | 'denied' | 'blocked';

export type LiveLocation = {
  permission: LocationPermission;
  /** Whether the device's location services (GPS) are switched on. */
  servicesEnabled: boolean | null;
  /** Latest position from the live watch; for display only. */
  fix: LocationFix | null;
  error: string | null;
  /** Shows the system permission prompt when it may still be shown; resolves to the new state. */
  requestPermission(): Promise<LocationPermission>;
  /** Reads the permission afresh (it can change in Settings at any time). */
  refreshPermission(): Promise<LocationPermission>;
  /** Whether location services (GPS) are on right now. */
  checkServices(): Promise<boolean>;
  /** A brand-new, highest-accuracy reading for a check-in/out. Throws when none is available. */
  getFreshFix(maxAccuracy?: number): Promise<LocationFix>;
  openSettings(): void;
  /** Android: asks the OS to turn on location; elsewhere opens Settings. */
  enableServices(): Promise<void>;
  /** Browser only: how to switch location back on, since a web page cannot open Settings. */
  settingsHelp?: string;
};

const FRESH_FIX_TIMEOUT_MS = 5_000;
const WATCHED_FIX_MAX_AGE_MS = 10_000;

export function toFix(loc: Location.LocationObject): LocationFix {
  return {
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? null,
    mocked: loc.mocked === true,
    timestamp: loc.timestamp,
  };
}

function permissionFrom(res: Location.LocationPermissionResponse): LocationPermission {
  if (res.granted) return 'granted';
  if (res.status === Location.PermissionStatus.UNDETERMINED) return 'undetermined';
  return res.canAskAgain ? 'denied' : 'blocked';
}

/**
 * Foreground GPS for the check-in screen. Watches position only while `active`
 * (the screen is focused) and never in the background.
 */
export function useLiveLocation(active: boolean): LiveLocation {
  const [permission, setPermission] = useState<LocationPermission>('checking');
  const [servicesEnabled, setServicesEnabled] = useState<boolean | null>(null);
  const [fix, setFix] = useState<LocationFix | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped to restart the watch, e.g. after location services are switched on. */
  const [retry, setRetry] = useState(0);
  const latest = useRef<LocationFix | null>(null);

  const checkPermission = useCallback(() => {
    Location.getForegroundPermissionsAsync()
      .then((res) => setPermission(permissionFrom(res)))
      .catch(() => setPermission('undetermined'));
  }, []);

  useEffect(() => {
    checkPermission();
    // Permission or GPS may be changed in Settings while the app is in the background.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        checkPermission();
        setRetry((n) => n + 1);
      }
    });
    return () => sub.remove();
  }, [checkPermission]);

  useEffect(() => {
    if (!active || permission !== 'granted') return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (cancelled) return;
      setServicesEnabled(enabled);
      if (!enabled) return;
      try {
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false, timeInterval: 4000, distanceInterval: 3 },
          (loc) => {
            const next = toFix(loc);
            latest.current = next;
            setFix(next);
            setError(null);
          },
          (reason) => setError(reason || 'Unable to read your location.'),
        );
        if (cancelled) sub.remove();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Unable to read your location.');
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [active, permission, retry]);

  const requestPermission = useCallback(async (): Promise<LocationPermission> => {
    try {
      const current = await Location.getForegroundPermissionsAsync();
      const next = current.granted || !current.canAskAgain ? permissionFrom(current) : permissionFrom(await Location.requestForegroundPermissionsAsync());
      setPermission(next);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to request location permission.');
      return 'denied';
    }
  }, []);

  const refreshPermission = useCallback(async (): Promise<LocationPermission> => {
    try {
      const next = permissionFrom(await Location.getForegroundPermissionsAsync());
      setPermission(next);
      return next;
    } catch {
      return 'undetermined';
    }
  }, []);

  const checkServices = useCallback(async () => {
    const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
    setServicesEnabled(enabled);
    if (enabled) setRetry((n) => n + 1);
    return enabled;
  }, []);

  const getFreshFix = useCallback(async (maxAccuracy = 50) => {
    const current = await Location.getForegroundPermissionsAsync();
    if (!current.granted) {
      setPermission(permissionFrom(current));
      throw new Error('Location permission is required.');
    }
    const previous = latest.current;
    if (previous && !previous.mocked && previous.accuracy !== null && previous.accuracy <= maxAccuracy &&
      Math.abs(Date.now() - previous.timestamp) <= WATCHED_FIX_MAX_AGE_MS) return previous;
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), FRESH_FIX_TIMEOUT_MS));
    const reading = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false }).then(toFix);
    const result = await Promise.race([reading, timeout]).catch(() => null);
    if (result) {
      latest.current = result;
      setFix(result);
      return result;
    }
    const watched = latest.current;
    if (watched && Date.now() - watched.timestamp < WATCHED_FIX_MAX_AGE_MS) return watched;
    throw new Error('Could not get a GPS fix. Move to an open area and try again.');
  }, []);

  const openSettings = useCallback(() => {
    Linking.openSettings().catch(() => undefined);
  }, []);

  const enableServices = useCallback(async () => {
    if (Platform.OS === 'android') {
      try {
        await Location.enableNetworkProviderAsync();
        setRetry((n) => n + 1);
        return;
      } catch {
        // user declined the system dialog
      }
    }
    openSettings();
  }, [openSettings]);

  return { permission, servicesEnabled, fix, error, requestPermission, refreshPermission, checkServices, getFreshFix, openSettings, enableServices };
}
