import type { StyleProp, ViewStyle } from 'react-native';

import type { AllowedArea, LocationFix } from '@/lib/api/types';

export type AttendanceMapProps = {
  areas: AllowedArea[];
  fix: LocationFix | null;
  /** Area to frame and emphasise (the containing or nearest one). */
  focusAreaId?: string;
  /** Colours the fence: true = inside (indigo), false = outside (red), null = unknown. */
  inside: boolean | null;
  /** Change this number to re-frame the map on the staff member and the area. */
  recenterSignal?: number;
  /** Height covered by overlays at the top / bottom of the map, kept clear when framing. */
  insetTop?: number;
  insetBottom?: number;
  style?: StyleProp<ViewStyle>;
};
