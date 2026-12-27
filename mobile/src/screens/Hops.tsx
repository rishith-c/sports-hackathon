import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import type { JumpClip } from '../../../web/src/contract';
import { T } from './parts';
import { hop, smooth } from './paths';
import { color, hue, size, space } from './theme';
import { markOf } from './words';

/** Every jump of the lesson as the line the hips really drew, side by side on one floor and one scale. The best is gold. */
export function Hops({ jumps, best }: { jumps: JumpClip[]; best: number | null }) {
  const [width, setWidth] = useState(0);
  const all = jumps.flatMap((j) => { const h = hop(j); return h ? [{ ...h, cm: markOf(j)?.value ?? null }] : []; });
  if (!all.length) return null;
  const gap = space.x12;
  const along = all.reduce((sum, h) => sum + h.along, 0);
  const high = Math.max(...all.map((h) => h.up));
  // One scale for both directions on a broad jump, so nothing looks higher or longer than it was.
  const broad = jumps[0]!.exercise === 'broadjump';
  const sx = Math.max(0, width - gap * (all.length + 1)) / along;
  const sy = broad ? Math.min(sx, size.hops / high) : size.hops / high;
  const tall = high * sy + space.x8;
  let x = gap;
  const drawn = all.map((h) => { const left = x; x += h.along * sx + gap; return { ...h, left }; });
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityLabel={all.map((h, i) => `Jump ${i + 1}, ${h.cm === null ? 'not measured' : `${h.cm} centimetres`}`).join('. ')}>
      {width > 0 && (
        <>
          <Svg width={width} height={tall + space.x4}>
            <Line x1={0} x2={width} y1={tall} y2={tall} stroke={color.line} strokeWidth={size.line} strokeLinecap="round" />
            {drawn.map((h) => {
              const on = h.n === best;
              const at = h.points.map((p) => ({ x: h.left + p.x * sx, y: tall - Math.max(0, p.y) * sy }));
              const top = at.reduce((a, b) => (b.y < a.y ? b : a));
              return [
                <Path key={`p${h.n}`} d={smooth(at)} stroke={on ? hue.gold.fill : hue.blue.fill} strokeWidth={on ? size.hopBest : size.hop} strokeLinecap="round" fill="none" />,
                <Circle key={`c${h.n}`} cx={top.x} cy={top.y} r={on ? size.hopBest : size.hop} fill={on ? hue.gold.edge : hue.blue.edge} />,
              ];
            })}
          </Svg>
          <View style={styles.names}>
            {drawn.map((h) => <T key={h.n} kind={h.n === best ? 'smallStrong' : 'small'} tone={h.n === best ? 'ink' : 'soft'} numberOfLines={1} style={[styles.name, { left: h.left, width: h.along * sx }]}>{h.cm === null ? '' : h.cm}</T>)}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  names: { height: size.hopNames },
  name: { position: 'absolute', textAlign: 'center' },
});
