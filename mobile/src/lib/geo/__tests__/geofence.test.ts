import type { AllowedArea, GeoPoint, LocationFix } from '@/lib/api/types';

import {
  distanceMeters,
  distanceToPolygonEdge,
  formatDistance,
  isPointInPolygon,
  measureAll,
  validateLocation,
  validatePunchLocation,
} from '@/lib/geo/geofence';

/** A point `north` / `east` metres away from `origin`. */
function offsetPoint(origin: GeoPoint, north: number, east: number): GeoPoint {
  return {
    latitude: origin.latitude + north / 111_320,
    longitude: origin.longitude + east / (111_320 * Math.cos((origin.latitude * Math.PI) / 180)),
  };
}

const office = { latitude: 11.5564, longitude: 104.9282 };
const circle: AllowedArea = { id: 'c', name: 'Office', kind: 'circle', center: office, radiusMeters: 150 };
const square = [
  offsetPoint(office, 100, -100),
  offsetPoint(office, 100, 100),
  offsetPoint(office, -100, 100),
  offsetPoint(office, -100, -100),
];
const polygon: AllowedArea = { id: 'p', name: 'Yard', kind: 'polygon', points: square };

const fixAt = (northM: number, eastM: number, extra: Partial<LocationFix> = {}): LocationFix => ({
  ...offsetPoint(office, northM, eastM),
  accuracy: 10,
  mocked: false,
  timestamp: Date.now(),
  ...extra,
});

describe('distanceMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceMeters(office, office)).toBe(0);
  });

  it('matches a known long distance (Paris → London ≈ 343.5 km)', () => {
    const paris = { latitude: 48.8566, longitude: 2.3522 };
    const london = { latitude: 51.5074, longitude: -0.1278 };
    expect(distanceMeters(paris, london) / 1000).toBeCloseTo(343.5, 0);
  });

  it('measures short offsets to within a metre', () => {
    expect(distanceMeters(office, offsetPoint(office, 0, 120))).toBeCloseTo(120, 0);
    expect(distanceMeters(office, offsetPoint(office, 80, 0))).toBeCloseTo(80, 0);
  });
});

describe('polygon helpers', () => {
  it('detects points inside and outside', () => {
    expect(isPointInPolygon(office, square)).toBe(true);
    expect(isPointInPolygon(offsetPoint(office, 0, 140), square)).toBe(false);
    expect(isPointInPolygon(offsetPoint(office, 99, 99), square)).toBe(true);
  });

  it('needs at least three vertices', () => {
    expect(isPointInPolygon(office, square.slice(0, 2))).toBe(false);
  });

  it('measures distance to the nearest edge', () => {
    expect(distanceToPolygonEdge(office, square)).toBeCloseTo(100, 0);
    expect(distanceToPolygonEdge(offsetPoint(office, 0, 160), square)).toBeCloseTo(60, 0);
  });
});

describe('measureAll', () => {
  it('puts containing areas first, then the nearest outside', () => {
    const far: AllowedArea = { id: 'far', name: 'Far', kind: 'circle', center: offsetPoint(office, 5000, 0), radiusMeters: 50 };
    const ordered = measureAll(fixAt(0, 120), [far, polygon, circle]);
    expect(ordered.map((m) => m.area.id)).toEqual(['c', 'p', 'far']);
    expect(ordered[0].inside).toBe(true);
    expect(ordered[1].inside).toBe(false);
  });
});

describe('validateLocation', () => {
  const opts = { maxAccuracyMeters: 50 };

  it('accepts a fix inside a circle', () => {
    const r = validateLocation(fixAt(40, 30), [circle], opts);
    expect(r.status).toBe('inside');
    expect(r.ok).toBe(true);
    expect(r.best?.distanceToCenter).toBeCloseTo(50, 0);
  });

  it('rejects a fix outside and reports how far to walk', () => {
    const r = validateLocation(fixAt(0, 400), [circle], opts);
    expect(r.status).toBe('outside');
    expect(r.ok).toBe(false);
    expect(r.best?.distanceToEdge).toBeCloseTo(250, 0);
  });

  it('accepts any one of several areas', () => {
    // 130 m east: inside the 150 m circle, outside the 200 m square.
    expect(validateLocation(fixAt(0, 130), [polygon], opts).status).toBe('outside');
    const r = validateLocation(fixAt(0, 130), [polygon, circle], opts);
    expect(r.status).toBe('inside');
    expect(r.best?.area.id).toBe('c');
    // Near the square's corner (≈134 m out): outside a 100 m circle, inside the polygon.
    const small: AllowedArea = { ...circle, id: 's', radiusMeters: 100 };
    expect(validateLocation(fixAt(-95, 95), [small], opts).status).toBe('outside');
    expect(validateLocation(fixAt(-95, 95), [small, polygon], opts).best?.area.id).toBe('p');
  });

  it('rejects fixes that are not accurate enough, even when inside', () => {
    expect(validateLocation(fixAt(0, 0, { accuracy: 80 }), [circle], opts).status).toBe('low_accuracy');
    expect(validateLocation(fixAt(0, 0, { accuracy: null }), [circle], opts).status).toBe('low_accuracy');
  });

  it('rejects mocked locations before anything else', () => {
    const r = validateLocation(fixAt(0, 0, { mocked: true }), [circle], opts);
    expect(r.status).toBe('mocked');
    expect(r.ok).toBe(false);
  });

  it('rejects staff with no assigned area', () => {
    expect(validateLocation(fixAt(0, 0), [], opts).status).toBe('no_areas');
  });

  it('treats the boundary as inside', () => {
    expect(validateLocation(fixAt(0, 149.5), [circle], opts).ok).toBe(true);
    expect(validateLocation(fixAt(0, 151), [circle], opts).ok).toBe(false);
  });
});

describe('validatePunchLocation', () => {
  const opts = { maxAccuracyMeters: 50 };

  it('applies the geofence to office punches', () => {
    expect(validatePunchLocation(fixAt(0, 400), [circle], 'office', opts).status).toBe('outside');
  });

  it('accepts remote and field punches anywhere, still reporting the nearest area', () => {
    const r = validatePunchLocation(fixAt(0, 5000), [circle], 'remote', opts);
    expect(r).toMatchObject({ status: 'unrestricted', ok: true });
    expect(r.best?.area.id).toBe('c');
    expect(validatePunchLocation(fixAt(0, 5000), [], 'field', opts).ok).toBe(true);
  });

  it('still rejects mocked or vague fixes for remote and field work', () => {
    expect(validatePunchLocation(fixAt(0, 0, { mocked: true }), [circle], 'remote', opts).status).toBe('mocked');
    expect(validatePunchLocation(fixAt(0, 0, { accuracy: 90 }), [circle], 'field', opts).status).toBe('low_accuracy');
  });
});

describe('formatDistance', () => {
  it('formats metres and kilometres', () => {
    expect(formatDistance(42.4)).toBe('42 m');
    expect(formatDistance(1530)).toBe('1.5 km');
    expect(formatDistance(23_400)).toBe('23 km');
  });
});
