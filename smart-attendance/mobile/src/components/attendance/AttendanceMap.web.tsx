import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';

import { AppText } from '@/components/ui/AppText';
import { MapPattern } from '@/components/ui/MapPattern';
import type { GeoPoint } from '@/lib/api/types';
import { areaCenter, areaOutline } from '@/lib/geo/geofence';
import { tr } from '@/lib/i18n';
import { colors } from '@/theme';

import type { AttendanceMapProps } from './map-types';
import { OFFICE_PIN_HEIGHT, OfficePin } from './OfficePin';
import { SchematicMap } from './SchematicMap';

const TILE_URL = process.env.EXPO_PUBLIC_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE = 256;
const MAX_ZOOM = 19;
const MIN_ZOOM = 3;
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;

/** Web Mercator position in pixels at zoom 0 (multiply by 2^zoom). */
function world(p: GeoPoint) {
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((p.latitude * Math.PI) / 180)));
  return {
    x: TILE * ((p.longitude + 180) / 360),
    y: TILE * (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)),
  };
}

/** Metres covered by one screen pixel at this latitude and zoom. */
function metersPerPixel(latitude: number, zoom: number) {
  return (EARTH_CIRCUMFERENCE_M * Math.cos((latitude * Math.PI) / 180)) / (TILE * 2 ** zoom);
}

/**
 * Browser map: real OpenStreetMap tiles with the work zone, the staff member's
 * position and GPS accuracy drawn on top. Framed so the person and the office
 * are both in view, clear of the cards above and below.
 */
export function AttendanceMap(props: AttendanceMapProps) {
  const { areas, fix, focusAreaId, inside, insetTop = 0, insetBottom = 0, style } = props;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [broken, setBroken] = useState(0);
  const focus = areas.find((a) => a.id === focusAreaId) ?? areas[0];

  if (!focus && !fix) return <SchematicMap {...props} />;

  const { w, h } = size;
  let content = null;

  if (w > 0 && h > 0) {
    const points: GeoPoint[] = [...(focus ? areaOutline(focus) : []), ...(fix ? [fix] : [])];
    const ws = points.map(world);
    const minX = Math.min(...ws.map((p) => p.x));
    const maxX = Math.max(...ws.map((p) => p.x));
    const minY = Math.min(...ws.map((p) => p.y));
    const maxY = Math.max(...ws.map((p) => p.y));
    // Room above for the office pin's label.
    const pinRoom = 56;
    const usableH = Math.max(80, h - insetTop - insetBottom - 48 - pinRoom);
    const usableW = Math.max(80, w - 64);
    // Fit the zone and the person, but never closer than about 120 m across.
    const fitX = maxX - minX > 0 ? Math.log2(usableW / (maxX - minX)) : MAX_ZOOM;
    const fitY = maxY - minY > 0 ? Math.log2(usableH / (maxY - minY)) : MAX_ZOOM;
    const centerLat = fix?.latitude ?? (focus ? areaCenter(focus).latitude : 0);
    const closest = Math.log2((EARTH_CIRCUMFERENCE_M * Math.cos((centerLat * Math.PI) / 180)) / (TILE * (120 / Math.min(usableW, usableH))));
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fitX, fitY, closest));
    const tileZoom = Math.min(MAX_ZOOM, Math.floor(zoom));
    const scale = 2 ** zoom;
    const tileSize = TILE * 2 ** (zoom - tileZoom);

    // Screen position of the frame's centre.
    const cx = ((minX + maxX) / 2) * scale;
    const cy = ((minY + maxY) / 2) * scale;
    const ox = w / 2 - cx;
    const oy = insetTop + 24 + pinRoom + usableH / 2 - cy;
    const toXY = (p: GeoPoint) => {
      const q = world(p);
      return { x: q.x * scale + ox, y: q.y * scale + oy };
    };
    const mpp = metersPerPixel(centerLat, zoom);

    const tiles = [];
    const count = 2 ** tileZoom;
    const x0 = Math.floor(-ox / tileSize);
    const x1 = Math.floor((w - ox) / tileSize);
    const y0 = Math.max(0, Math.floor(-oy / tileSize));
    const y1 = Math.min(count - 1, Math.floor((h - oy) / tileSize));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const wrapped = ((tx % count) + count) % count;
        const uri = TILE_URL.replace('{z}', String(tileZoom)).replace('{x}', String(wrapped)).replace('{y}', String(ty));
        tiles.push(
          <Image
            key={`${tileZoom}/${tx}/${ty}`}
            source={{ uri }}
            onError={() => setBroken((n) => n + 1)}
            style={{ position: 'absolute', left: ox + tx * tileSize, top: oy + ty * tileSize, width: tileSize + 0.5, height: tileSize + 0.5 }}
          />,
        );
      }
    }

    const zoneStroke = inside === false ? 'rgba(220,37,37,0.75)' : 'rgba(43,69,244,0.75)';
    const zoneFill = inside === false ? 'rgba(220,37,37,0.12)' : 'rgba(43,69,244,0.16)';
    const me = fix ? toXY(fix) : null;
    const office = focus ? toXY(areaCenter(focus)) : null;
    const halo = fix ? Math.max(34, (fix.accuracy ?? 0) / mpp) : 0;

    content = (
      <>
        <View style={styles.tiles} pointerEvents="none">{broken < 4 ? tiles : null}</View>
        <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
          {areas.map((area) => {
            const emphasised = area.id === focus?.id;
            const stroke = emphasised ? zoneStroke : 'rgba(100,100,120,0.55)';
            const fill = emphasised ? zoneFill : 'rgba(100,100,120,0.10)';
            if (area.kind === 'circle') {
              const c = toXY(area.center);
              return <Circle key={area.id} cx={c.x} cy={c.y} r={Math.max(6, area.radiusMeters / mpp)} fill={fill} stroke={stroke} strokeWidth={1.5} />;
            }
            const pts = area.points.map(toXY).map((p) => `${p.x},${p.y}`).join(' ');
            return <Polygon key={area.id} points={pts} fill={fill} stroke={stroke} strokeWidth={1.5} />;
          })}
          {me && office && inside === false ? (
            <Line x1={me.x} y1={me.y} x2={office.x} y2={office.y} stroke={colors.ink} strokeWidth={2} strokeDasharray="6 6" strokeOpacity={0.55} />
          ) : null}
          {me ? <Circle cx={me.x} cy={me.y} r={halo} fill="rgba(43,69,244,0.24)" /> : null}
        </Svg>
        {me ? (
          <View style={[styles.userPin, { left: me.x - 26, top: me.y - 26 }]} pointerEvents="none" accessibilityLabel={tr('You are here')}>
            <Ionicons name="person" size={24} color={colors.primary} />
          </View>
        ) : null}
        {areas.map((area) => {
          const p = toXY(areaCenter(area));
          return (
            <View key={area.id} style={[styles.officeAnchor, { left: p.x - 100, top: p.y - OFFICE_PIN_HEIGHT + 4 }]} pointerEvents="none">
              <OfficePin name={area.name} />
            </View>
          );
        })}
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
      {broken < 4 ? (
        <Pressable
          accessibilityRole="link"
          style={[styles.attribution, { bottom: insetBottom + 6 }]}
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}>
          <AppText variant="caption" style={{ fontSize: 10 }}>© OpenStreetMap</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.mapLand },
  tiles: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, filter: 'saturate(0.45) brightness(1.04)' },
  officeAnchor: { position: 'absolute', width: 200, alignItems: 'center' },
  userPin: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 14px rgba(15,19,36,0.22)',
  },
  attribution: { position: 'absolute', right: 6, backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 5, borderRadius: 4 },
});
