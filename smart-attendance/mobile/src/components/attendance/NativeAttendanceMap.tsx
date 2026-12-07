import Ionicons from '@expo/vector-icons/Ionicons';
import { Camera, GeoJSONSource, Layer, Map, ViewAnnotation, type CameraRef, type StyleSpecification } from '@maplibre/maplibre-react-native';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import type { GeoPoint } from '@/lib/api/types';
import { areaCenter, areaOutline, regionFor } from '@/lib/geo/geofence';
import { colors } from '@/theme';

import type { AttendanceMapProps } from './map-types';
import { SchematicMap } from './SchematicMap';

const OSM_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: [process.env.EXPO_PUBLIC_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': colors.mapLand } },
    { id: 'osm', type: 'raster', source: 'osm' },
  ],
};

function coordinate(point: GeoPoint): [number, number] {
  return [point.longitude, point.latitude];
}

function circle(center: GeoPoint, radius: number) {
  const { latitudeDelta, longitudeDelta } = regionFor([center], radius);
  return Array.from({ length: 48 }, (_, index) => {
    const angle = index * Math.PI / 24;
    return [center.longitude + longitudeDelta / 2 * Math.cos(angle), center.latitude + latitudeDelta / 2 * Math.sin(angle)];
  });
}

function polygon(ring: number[][]) {
  return { type: 'Polygon' as const, coordinates: [[...ring, ring[0]]] };
}

export default function NativeAttendanceMap(props: AttendanceMapProps) {
  const [failed, setFailed] = useState(false);
  const camera = useRef<CameraRef>(null);
  const { areas, fix, focusAreaId, inside, recenterSignal, insetTop = 0, insetBottom = 0, style } = props;
  const focus = areas.find((area) => area.id === focusAreaId) ?? areas[0];
  const hasFix = fix != null;

  const frame = (duration: number) => {
    const points = [...(focus ? areaOutline(focus) : []), ...(fix ? [fix] : [])];
    if (!points.length) return;
    const { latitude, longitude, latitudeDelta, longitudeDelta } = regionFor(points, 70);
    camera.current?.fitBounds([
      longitude - longitudeDelta / 2, latitude - latitudeDelta / 2,
      longitude + longitudeDelta / 2, latitude + latitudeDelta / 2,
    ], {
      duration,
      padding: { top: insetTop + 28, bottom: insetBottom + 16, left: 32, right: 32 },
    });
  };
  const frameFromEffect = useEffectEvent(frame);

  // Subsequent location updates move the marker without interrupting panning.
  useEffect(() => {
    frameFromEffect(350);
  }, [hasFix, recenterSignal, focusAreaId]);

  if (failed || (!focus && !fix)) return <SchematicMap {...props} />;

  return (
    <View style={[styles.root, style]}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={OSM_STYLE}
        logo={false}
        attribution={false}
        compass={false}
        touchPitch={false}
        touchRotate={false}
        onDidFinishLoadingStyle={() => frame(0)}
        onDidFailLoadingMap={() => setFailed(true)}>
        <Camera ref={camera} initialViewState={{ center: coordinate(focus ? areaCenter(focus) : fix!), zoom: 15 }} />
        {areas.map((area) => {
          const selected = area.id === focus?.id;
          const ring = area.kind === 'circle' ? circle(area.center, area.radiusMeters) : area.points.map(coordinate);
          return (
            <GeoJSONSource id={'fence-' + area.id} key={area.id} data={polygon(ring)}>
              <Layer id={'fill-' + area.id} type="fill" paint={{ 'fill-color': selected ? (inside === false ? '#DC2525' : colors.primary) : colors.textSubtle, 'fill-opacity': 0.14 }} />
              <Layer id={'outline-' + area.id} type="line" paint={{ 'line-color': selected ? (inside === false ? '#DC2525' : colors.primary) : colors.textSubtle, 'line-width': 2, 'line-opacity': 0.65 }} />
            </GeoJSONSource>
          );
        })}
        {areas.map((area) => (
          <ViewAnnotation id={'pin-' + area.id} key={area.id} lngLat={coordinate(areaCenter(area))}>
            <View style={styles.officePin} accessibilityLabel={area.name}>
              <Ionicons name="business" size={13} color="#fff" />
            </View>
          </ViewAnnotation>
        ))}
        {fix?.accuracy ? (
          <GeoJSONSource id="gps-accuracy" data={polygon(circle(fix, fix.accuracy))}>
            <Layer id="gps-accuracy-fill" type="fill" paint={{ 'fill-color': colors.primary, 'fill-opacity': 0.24 }} />
          </GeoJSONSource>
        ) : null}
        {fix ? (
          <ViewAnnotation id="gps-position" lngLat={coordinate(fix)}>
            <View style={styles.userPin}>
              <Ionicons name="person" size={24} color={colors.primary} />
            </View>
          </ViewAnnotation>
        ) : null}
      </Map>
      <Pressable
        accessibilityRole="link"
        style={[styles.attribution, { bottom: insetBottom + 6 }]}
        onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}>
        <AppText variant="caption">© OpenStreetMap contributors</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.mapLand },
  officePin: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  userPin: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#0F1324', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  attribution: { position: 'absolute', right: 8, backgroundColor: '#fff', paddingHorizontal: 6, borderRadius: 4 },
});
