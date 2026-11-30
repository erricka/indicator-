import { memo, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';

import { colors } from '@/theme';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Road = { x1: number; y1: number; x2: number; y2: number; w: number };
type Block = { x: number; y: number; w: number; h: number; fill: string };

/** A deterministic, stylised street grid — card backgrounds and the map fallback. */
function buildPattern(seed: number, width: number, height: number) {
  const r = rng(seed);
  const roads: Road[] = [];
  const blocks: Block[] = [];
  for (let i = 0; i < 6; i++) {
    blocks.push({
      x: r() * width,
      y: r() * height,
      w: 30 + r() * 70,
      h: 20 + r() * 50,
      fill: r() > 0.55 ? colors.mapPark : colors.mapBlock,
    });
  }
  // Two families of roughly parallel streets at slight angles, plus a few arterials.
  for (let i = -2; i < 12; i++) {
    const x = i * 46 + r() * 18;
    const tilt = 40 + r() * 40;
    roads.push({ x1: x, y1: -10, x2: x + tilt, y2: height + 10, w: r() > 0.8 ? 7 : 3 });
  }
  for (let j = -1; j < 10; j++) {
    const y = j * 38 + r() * 14;
    const tilt = -30 + r() * 30;
    roads.push({ x1: -10, y1: y, x2: width + 10, y2: y + tilt, w: r() > 0.8 ? 7 : 3 });
  }
  roads.push({ x1: -10, y1: height * 0.7, x2: width + 10, y2: height * 0.2, w: 10 });
  return { roads, blocks };
}

export const MapPattern = memo(function MapPattern({
  seed = 7,
  style,
  opacity = 1,
}: {
  seed?: number;
  style?: StyleProp<ViewStyle>;
  opacity?: number;
}) {
  const W = 400;
  const H = 300;
  const { roads, blocks } = useMemo(() => buildPattern(seed, W, H), [seed]);
  return (
    <View style={[StyleSheet.absoluteFill, { opacity }, style]} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={W} height={H} fill={colors.mapLand} />
        {blocks.map((b, i) => (
          <Rect key={`b${i}`} x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill={b.fill} />
        ))}
        {roads.map((l, i) => (
          <Line
            key={`r${i}`}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke={colors.mapRoad}
            strokeWidth={l.w}
            strokeLinecap="round"
          />
        ))}
      </Svg>
    </View>
  );
});
