import type { AttendanceMapProps } from './map-types';
import { SchematicMap } from './SchematicMap';

/** Browser preview of the geofence and current position. */
export function AttendanceMap(props: AttendanceMapProps) {
  return <SchematicMap {...props} />;
}
