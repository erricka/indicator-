import type { AttendanceMapProps } from './map-types';
import { SchematicMap } from './SchematicMap';

/**
 * Web preview: react-native-maps is native-only, so the browser build draws the
 * same geofence with SVG. The iOS and Android apps render Google Maps.
 */
export function AttendanceMap(props: AttendanceMapProps) {
  return <SchematicMap {...props} />;
}
