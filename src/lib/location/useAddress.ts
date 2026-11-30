import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { GeoPoint } from '@/lib/api/types';
import { distanceMeters } from '@/lib/geo/geofence';

/**
 * Street-level description of where the staff member is, for remote and field
 * work. Uses the platform geocoder (Google's on Android, Apple's on iOS) and only
 * looks up again after moving 100 m. Not available on the web preview.
 */
export function useAddress(point: GeoPoint | null, enabled: boolean): string | null {
  const [address, setAddress] = useState<string | null>(null);
  const last = useRef<GeoPoint | null>(null);

  useEffect(() => {
    if (!enabled || !point || Platform.OS === 'web') return;
    if (last.current && distanceMeters(last.current, point) < 100) return;
    last.current = point;
    let cancelled = false;
    Location.reverseGeocodeAsync({ latitude: point.latitude, longitude: point.longitude })
      .then(([a]) => {
        if (cancelled || !a) return;
        const place = a.name || [a.streetNumber, a.street].filter(Boolean).join(' ');
        const area = a.district || a.subregion || a.city || a.region;
        setAddress([place, area].filter(Boolean).join(', ') || null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, point]);

  return enabled ? address : null;
}
