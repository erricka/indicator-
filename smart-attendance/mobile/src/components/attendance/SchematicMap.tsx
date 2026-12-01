import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';

import { AppText } from '@/components/ui/AppText';
import { MapPattern } from '@/components/ui/MapPattern';
import type { GeoPoint } from '@/lib/api/types';
import { areaOutline, regionFor } from '@/lib/geo/geofence';
import { colors } from '@/theme';

import type { AttendanceMapProps } from './map-types';
import { tr } from '@/lib/i18n';

const M_PER_DEG = 111_320;

/**
 * Map drawn with SVG: the geofence and the staff member's position to scale on
 * a stylised street background. Used on the web preview and on Android builds
 * that have no Google Maps key yet (Google Maps would refuse to start).
 */
export function SchematicMap({
  areas,
  fix,
  focusAreaId,
  inside,
  style,
  notice,
  insetTop = 0,
  insetBottom = 0,
}: AttendanceMapProps & { notice?: string }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const focus = areas.find((a) => a.id === focusAreaId) ?? areas[0];
  const framePoints: GeoPoint[] = [...(focus ? areaOutline(focus) : []), ...(fix ? [fix] : [])];
  const { w, h } = size;

  let content = null;
  if (w > 0 && framePoints.length > 0) {
    const region = regionFor(framePoints, 70);
    const mPerDegLon = M_PER_DEG * Math.cos((region.latitude * Math.PI) / 180);
    const usableH = Math.max(40, h - insetTop - insetBottom);
    const pxPerM = Math.min(w / (region.longitudeDelta * mPerDegLon), usableH / (region.latitudeDelta * M_PER_DEG));
    const centerY = insetTop + usableH / 2;
    const toXY = (p: GeoPoint) => ({
      x: w / 2 + (p.longitude - region.longitude) * mPerDegLon * pxPerM,
      y: centerY - (p.latitude - region.latitude) * M_PER_DEG * pxPerM,
    });
    const fenceStroke = inside === false ? 'rgba(220,37,37,0.6)' : 'rgba(43,69,244,0.45)';
    const fenceFill = inside === false ? 'rgba(220,37,37,0.10)' : colors.primaryFence;
    const me = fix ? toXY(fix) : null;

    content = (
      <>
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          {areas.map((area) => {
            const emphasised = area.id === focus?.id;
            const stroke = emphasised ? fenceStroke : colors.textSubtle;
            const fill = emphasised ? fenceFill : 'rgba(138,138,153,0.10)';
            if (area.kind === 'circle') {
              const c = toXY(area.center);
              return (
                <Circle
                  key={area.id}
                  cx={c.x}
                  cy={c.y}
                  r={Math.max(4, area.radiusMeters * pxPerM)}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={2}
                />
              );
            }
            const pts = area.points.map(toXY).map((p) => `${p.x},${p.y}`).join(' ');
            return <Polygon key={area.id} points={pts} fill={fill} stroke={stroke} strokeWidth={1.5} />;
          })}
          {me && fix?.accuracy ? (
            <Circle cx={me.x} cy={me.y} r={Math.max(30, fix.accuracy * pxPerM)} fill="rgba(43,69,244,0.20)" />
          ) : null}
        </Svg>
        {me ? (
          <View style={[styles.userMarker, { left: me.x - 26, top: me.y - 26 }]} pointerEvents="none">
            <View style={styles.userDot}>
              <Ionicons name="person" size={20} color={colors.primary} />
            </View>
          </View>
        ) : null}
      </>
    );
  }

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      accessibilityLabel={tr('Map of your position and the allowed work area')}>
      <MapPattern seed={11} street />
      {content}
      {notice ? (
        <View style={styles.notice}>
          <AppText variant="caption" muted numberOfLines={2}>
            {notice}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.mapLand },
  userMarker: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    marginLeft: 0,
    backgroundColor: colors.primaryHalo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  notice: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
