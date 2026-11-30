import type { AllowedArea, GeoPoint, LocationFix, WorkMode } from '@/lib/api/types';

/** Mean Earth radius (IUGG), metres. */
const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two points, in metres (haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

type XY = { x: number; y: number };

/**
 * Projects `p` to metres on a flat plane centred on `origin` (equirectangular).
 * Accurate to well under a metre over the few hundred metres a work site spans.
 */
function project(origin: GeoPoint, p: GeoPoint): XY {
  const metersPerDegLat = (Math.PI * EARTH_RADIUS_M) / 180;
  return {
    x: (p.longitude - origin.longitude) * metersPerDegLat * Math.cos(toRad(origin.latitude)),
    y: (p.latitude - origin.latitude) * metersPerDegLat,
  };
}

/** Ray-casting point-in-polygon test. */
export function isPointInPolygon(point: GeoPoint, polygon: GeoPoint[]): boolean {
  if (polygon.length < 3) return false;
  const pts = polygon.map((v) => project(point, v));
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    // The test point is the projection origin (0, 0).
    const crosses = (a.y > 0) !== (b.y > 0) && 0 < ((b.x - a.x) * (0 - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Shortest distance from `point` to the polygon's outline, in metres. */
export function distanceToPolygonEdge(point: GeoPoint, polygon: GeoPoint[]): number {
  const pts = polygon.map((v) => project(point, v));
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / lenSq));
    best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  return best;
}

/** Display centre of an area: the circle centre, or the polygon's vertex average. */
export function areaCenter(area: AllowedArea): GeoPoint {
  if (area.kind === 'circle') return area.center;
  const n = area.points.length || 1;
  return {
    latitude: area.points.reduce((s, p) => s + p.latitude, 0) / n,
    longitude: area.points.reduce((s, p) => s + p.longitude, 0) / n,
  };
}

export type AreaMeasurement = {
  area: AllowedArea;
  inside: boolean;
  /** Metres from the point to the area's centre. */
  distanceToCenter: number;
  /** Metres from the point to the boundary (how far to walk in, or how deep inside). */
  distanceToEdge: number;
};

export function measureArea(point: GeoPoint, area: AllowedArea): AreaMeasurement {
  const distanceToCenter = distanceMeters(point, areaCenter(area));
  if (area.kind === 'circle') {
    return {
      area,
      inside: distanceToCenter <= area.radiusMeters,
      distanceToCenter,
      distanceToEdge: Math.abs(area.radiusMeters - distanceToCenter),
    };
  }
  return {
    area,
    inside: isPointInPolygon(point, area.points),
    distanceToCenter,
    distanceToEdge: distanceToPolygonEdge(point, area.points),
  };
}

/** Areas ordered by relevance: containing areas first (deepest inside), then nearest outside. */
export function measureAll(point: GeoPoint, areas: AllowedArea[]): AreaMeasurement[] {
  return areas
    .map((area) => measureArea(point, area))
    .sort((a, b) => {
      if (a.inside !== b.inside) return a.inside ? -1 : 1;
      return a.inside ? b.distanceToEdge - a.distanceToEdge : a.distanceToEdge - b.distanceToEdge;
    });
}

/** `unrestricted`: remote / field work, where any genuine, accurate position is accepted. */
export type GeofenceStatus = 'inside' | 'outside' | 'low_accuracy' | 'mocked' | 'no_areas' | 'unrestricted';

export type GeofenceResult = {
  status: GeofenceStatus;
  /** True only when check-in may proceed. */
  ok: boolean;
  /** The containing area, or the nearest one when outside. */
  best: AreaMeasurement | null;
  accuracy: number | null;
};

export type GeofenceOptions = {
  /** Reject fixes whose accuracy radius is larger than this, in metres. */
  maxAccuracyMeters: number;
};

/**
 * Decides whether a staff member may punch from `fix`.
 *
 * Policy (in order):
 * 1. The staff member must have at least one allowed area.
 * 2. Positions the OS flags as mocked are rejected.
 * 3. The fix must be accurate enough (`accuracy <= maxAccuracyMeters`); a vague fix
 *    could put someone 200 m away "inside" the fence.
 * 4. The point must lie inside at least one area.
 *
 * The backend must run the same checks: anything on the device can be tampered with.
 */
export function validateLocation(
  fix: LocationFix,
  areas: AllowedArea[],
  { maxAccuracyMeters }: GeofenceOptions,
): GeofenceResult {
  const accuracy = fix.accuracy;
  if (areas.length === 0) return { status: 'no_areas', ok: false, best: null, accuracy };

  const best = measureAll(fix, areas)[0] ?? null;
  if (fix.mocked) return { status: 'mocked', ok: false, best, accuracy };
  if (accuracy == null || accuracy > maxAccuracyMeters) {
    return { status: 'low_accuracy', ok: false, best, accuracy };
  }
  if (best?.inside) return { status: 'inside', ok: true, best, accuracy };
  return { status: 'outside', ok: false, best, accuracy };
}

/**
 * Location policy per work mode. Office punches must be inside an allowed area.
 * Remote and field punches still need a genuine (not mocked), accurate fix, which
 * is recorded, but are not tied to an area.
 */
export function validatePunchLocation(
  fix: LocationFix,
  areas: AllowedArea[],
  mode: WorkMode,
  options: GeofenceOptions,
): GeofenceResult {
  if (mode === 'office') return validateLocation(fix, areas, options);
  const best = measureAll(fix, areas)[0] ?? null;
  const accuracy = fix.accuracy;
  if (fix.mocked) return { status: 'mocked', ok: false, best, accuracy };
  if (accuracy == null || accuracy > options.maxAccuracyMeters) {
    return { status: 'low_accuracy', ok: false, best, accuracy };
  }
  return { status: 'unrestricted', ok: true, best, accuracy };
}

/** Bounding region that fits every given point plus `paddingMeters` around them. */
export function regionFor(points: GeoPoint[], paddingMeters = 120) {
  const lats = points.map((p) => p.latitude);
  const lons = points.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const latitude = (minLat + maxLat) / 2;
  const longitude = (minLon + maxLon) / 2;
  const padLat = paddingMeters / 111_320;
  const padLon = paddingMeters / (111_320 * Math.max(0.1, Math.cos(toRad(latitude))));
  return {
    latitude,
    longitude,
    latitudeDelta: maxLat - minLat + padLat * 2,
    longitudeDelta: maxLon - minLon + padLon * 2,
  };
}

/** Points that outline an area, used to frame the map. */
export function areaOutline(area: AllowedArea): GeoPoint[] {
  if (area.kind === 'polygon') return area.points;
  const dLat = area.radiusMeters / 111_320;
  const dLon = area.radiusMeters / (111_320 * Math.max(0.1, Math.cos(toRad(area.center.latitude))));
  const { latitude, longitude } = area.center;
  return [
    { latitude: latitude + dLat, longitude },
    { latitude: latitude - dLat, longitude },
    { latitude, longitude: longitude + dLon },
    { latitude, longitude: longitude - dLon },
  ];
}

/** "35 m" / "1.2 km" */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`;
}
