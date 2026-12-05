import { lazy, Suspense } from 'react';

import { config } from '@/config';

import type { AttendanceMapProps } from './map-types';
import { SchematicMap } from './SchematicMap';

const NativeAttendanceMap = lazy(() => import('./NativeAttendanceMap'));

export function AttendanceMap(props: AttendanceMapProps) {
  if (config.isExpoGo) return <SchematicMap {...props} />;

  return (
    <Suspense fallback={<SchematicMap {...props} />}>
      <NativeAttendanceMap {...props} />
    </Suspense>
  );
}
