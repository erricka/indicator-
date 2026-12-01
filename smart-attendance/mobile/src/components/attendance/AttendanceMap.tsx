import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, Polygon, type MapStyleElement } from 'react-native-maps';

import { config } from '@/config';
import { areaCenter, areaOutline, regionFor } from '@/lib/geo/geofence';
import { colors } from '@/theme';

import type { AttendanceMapProps } from './map-types';
import { SchematicMap } from './SchematicMap';
import { tr } from '@/lib/i18n';

/** Muted Google Maps style matching the light grey map in the design. */
const MAP_STYLE: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#eeeef1' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8a8a99' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#cfebc9' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#f6f1e6' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#cdd8f3' }] },
];

const useGoogle = Platform.OS === 'android' ? config.googleMaps.android : config.googleMaps.ios;

/** Custom marker views must render once with tracking on, or Android draws them blank. */
function useSettledMarker() {
  const [tracks, setTracks] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setTracks(false), 600);
    return () => clearTimeout(t);
  }, []);
  return tracks;
}

/**
 * Google Maps (via react-native-maps) showing the allowed areas and the staff
 * member's live position. iOS falls back to Apple Maps until an iOS Google Maps
 * key is configured; Android without a key uses the schematic map because the
 * Google Maps SDK refuses to start without one.
 */
export function AttendanceMap(props: AttendanceMapProps) {
  if (Platform.OS === 'android' && !config.googleMaps.android) {
    return <SchematicMap {...props} notice={tr("Set GOOGLE_MAPS_ANDROID_API_KEY to show Google Maps.")} />;
  }
  return <NativeMap {...props} />;
}

function NativeMap({
  areas,
  fix,
  focusAreaId,
  inside,
  recenterSignal = 0,
  insetTop = 0,
  insetBottom = 0,
  style,
}: AttendanceMapProps) {
  const mapRef = useRef<MapView>(null);
  const framedWithFix = useRef(false);
  const tracksViewChanges = useSettledMarker();
  const focus = areas.find((a) => a.id === focusAreaId) ?? areas[0];

  const frame = (animated: boolean) => {
    const points = [...(focus ? areaOutline(focus) : []), ...(fix ? [fix] : [])];
    if (points.length === 0) return;
    mapRef.current?.fitToCoordinates(points, {
      edgePadding: { top: insetTop + 40, right: 50, bottom: insetBottom + 40, left: 50 },
      animated,
    });
  };

  const onFrame = useEffectEvent((animated: boolean) => frame(animated));
  const hasFix = fix != null;

  // Frame the area first, then once more when the first GPS fix arrives.
  // Later fixes do not move the camera, so the user can pan freely.
  useEffect(() => {
    if (hasFix && !framedWithFix.current) {
      framedWithFix.current = true;
      onFrame(true);
    }
  }, [hasFix]);

  useEffect(() => {
    if (recenterSignal > 0) onFrame(true);
  }, [recenterSignal]);

  const initialRegion = regionFor(focus ? areaOutline(focus) : fix ? [fix] : [{ latitude: 0, longitude: 0 }], 150);
  const fenceStroke = inside === false ? 'rgba(220,37,37,0.6)' : 'rgba(43,69,244,0.45)';
  const fenceFill = inside === false ? 'rgba(220,37,37,0.10)' : colors.primaryFence;

  return (
    <View style={[styles.root, style]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={useGoogle ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        initialRegion={initialRegion}
        customMapStyle={useGoogle ? MAP_STYLE : undefined}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsPointsOfInterests={false}
        showsCompass={false}
        toolbarEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}
        loadingEnabled
        loadingBackgroundColor={colors.mapLand}
        loadingIndicatorColor={colors.primary}
        onMapReady={() => frame(false)}>
        {areas.map((area) => {
          const emphasised = area.id === focus?.id;
          const stroke = emphasised ? fenceStroke : colors.textSubtle;
          const fill = emphasised ? fenceFill : 'rgba(138,138,153,0.12)';
          return area.kind === 'circle' ? (
            <Circle
              key={`fence-${area.id}`}
              center={area.center}
              radius={area.radiusMeters}
              strokeColor={stroke}
              fillColor={fill}
              strokeWidth={2}
            />
          ) : (
            <Polygon key={`fence-${area.id}`} coordinates={area.points} strokeColor={stroke} fillColor={fill} strokeWidth={2} />
          );
        })}

        {areas.map((area) => (
          <Marker
            key={`pin-${area.id}`}
            coordinate={areaCenter(area)}
            title={area.name}
            description={area.address}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={tracksViewChanges}>
            <View style={styles.officePin}>
              <Ionicons name="business" size={13} color="#fff" />
            </View>
          </Marker>
        ))}

        {fix?.accuracy ? (
          <Circle center={fix} radius={fix.accuracy} strokeWidth={0} fillColor="rgba(43,69,244,0.18)" />
        ) : null}

        {fix ? (
          <Marker
            coordinate={fix}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={tracksViewChanges}
            zIndex={10}
            title={tr('You are here')}>
            <View style={styles.userHalo}>
              <View style={styles.userDot}>
                <Ionicons name="person" size={20} color={colors.primary} />
              </View>
            </View>
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.mapLand },
  officePin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  userHalo: {
    width: 64,
    height: 64,
    borderRadius: 32,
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
  },
});
