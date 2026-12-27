import { memo, useEffect, useMemo, type ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedProps, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Ellipse, G, Path, Rect } from 'react-native-svg';
import { AWAY, between, poked, posed, rig, STILL, type Joints, type M, type Placed, type PoseName } from './rig';
import { character, FRAME, type Node } from './scene';

const MovingG = Animated.createAnimatedComponent(G);
const MovingPath = Animated.createAnimatedComponent(Path);
const TAGS: Record<string, ComponentType<any>> = { g: G, path: Path, ellipse: Ellipse, rect: Rect };
/** Seconds to go from one pose to the next. */
const CHANGE = 0.28;

/** Fixed drawing: nothing in it moves. With `placed` it is one moment of the character. */
export function still(nodes: Node[], placed?: Placed, key = ''): React.ReactNode[] {
  return nodes.map((node, i) => {
    if (node.o && placed && !placed.o[node.o]) return null;
    const Tag = TAGS[node.tag]!, at = (node.m && placed ? placed.m[node.m] : node.at) as M | undefined;
    return (
      <Tag key={key + i} {...node.a} {...(node.md && placed ? { d: placed.d[node.md] } : null)} {...(at ? { transform: at } : null)}>
        {node.kids ? still(node.kids, placed, key + i + '.') : undefined}
      </Tag>
    );
  });
}

interface MovingProps { node: Node; placed: SharedValue<Placed>; first: Placed }

const Group = memo(function Group({ node, placed, first }: MovingProps) {
  const { m, o, at, kids } = node;
  const animatedProps = useAnimatedProps(() => {
    const now = placed.value;
    return { matrix: o && !now.o[o] ? AWAY : m ? now.m[m] : [1, 0, 0, 1, 0, 0] } as object;
  });
  const start = o && !first.o[o] ? AWAY : m ? first.m[m]! : ([1, 0, 0, 1, 0, 0] as M);
  const inside = moving(kids!, placed, first);
  return <MovingG transform={start} animatedProps={animatedProps}>{at ? <G transform={at as M}>{inside}</G> : inside}</MovingG>;
});

const Limb = memo(function Limb({ node, placed, first }: MovingProps) {
  const { md, o, a } = node;
  const animatedProps = useAnimatedProps(() => ({ d: o && !placed.value.o[o] ? 'M-900 0' : placed.value.d[md!]! }));
  return <MovingPath {...a} d={o && !first.o[o] ? 'M-900 0' : first.d[md!]} animatedProps={animatedProps} />;
});

function moving(nodes: Node[], placed: SharedValue<Placed>, first: Placed): React.ReactNode[] {
  return nodes.map((node, i) => {
    if (node.md) return <Limb key={i} node={node} placed={placed} first={first} />;
    if (node.m || node.o) return <Group key={i} node={node} placed={placed} first={first} />;
    if (node.kids) return <G key={i} {...(node.at ? { transform: node.at as M } : null)}>{moving(node.kids, placed, first)}</G>;
    return still([node], undefined, i + '-');
  });
}

export interface ActorProps {
  pose: PoseName;
  /** Width in points of the part of the drawing named by `box`. */
  size: number;
  /** The layout box, in the drawing's own units. What rises above it still shows. */
  box: { x: number; y: number; w: number; h: number };
  /** Drawn behind and in front of the character. */
  under?: Node[];
  over?: Node[];
  moves?: boolean;
  flip?: boolean;
  /** Counts taps; each one makes the character spring. */
  taps?: SharedValue<number>;
}

/** The character in a box, doing a pose on the UI thread. Every picture with the character in it is one of these. */
export const Actor = memo(function Actor({ pose, size, box, under, over, moves = true, flip, taps }: ActorProps) {
  const calm = useReducedMotion() || !moves;
  const k = size / box.w;
  const first = useMemo(() => rig(posed(pose, calm ? STILL[pose] : 0)), [calm, calm ? pose : null]);
  return (
    <View style={{ width: size, height: box.h * k }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg
        style={[styles.sheet, { left: (FRAME.x - box.x) * k, top: (FRAME.y - box.y) * k }, flip && styles.flip]}
        width={FRAME.w * k} height={FRAME.h * k} viewBox={`${FRAME.x} ${FRAME.y} ${FRAME.w} ${FRAME.h}`}>
        {under && still(under)}
        {calm ? still(character, first) : <Living pose={pose} first={first} taps={taps} />}
        {over && still(over)}
      </Svg>
    </View>
  );
});

function Living({ pose, first, taps }: { pose: PoseName; first: Placed; taps?: SharedValue<number> }) {
  const placed = useSharedValue(first);
  const want = useSharedValue(pose);
  const state = useSharedValue<{ pose: PoseName; t: number; from: Joints | null; last: Joints | null; mix: number; tap: number; seen: number; clock: number }>(
    { pose, t: 0, from: null, last: null, mix: 1, tap: 9, seen: 0, clock: 0 });
  useEffect(() => { want.value = pose; }, [pose, want]);

  useFrameCallback(({ timeSinceFirstFrame }) => {
    'worklet';
    const s = state.value, dt = Math.min(0.1, (timeSinceFirstFrame - s.clock) / 1000);
    // Sixty pictures a second are enough, also on a 120 Hz screen.
    if (dt >= 0 && dt < 0.0145) return;
    s.clock = timeSinceFirstFrame;
    const step = Math.max(0, dt);
    if (want.value !== s.pose) { s.from = s.last; s.pose = want.value; s.t = 0; s.mix = s.from ? 0 : 1; }
    s.t += step; s.tap += step; s.mix = Math.min(1, s.mix + step / CHANGE);
    if (taps && taps.value !== s.seen) { s.seen = taps.value; s.tap = 0; }
    let j = posed(s.pose, s.t);
    if (s.mix < 1 && s.from) j = between(s.from, j, s.mix);
    s.last = j;
    placed.value = rig(poked(j, s.tap));
  });

  return useMemo(() => <>{moving(character, placed, first)}</>, [placed, first]);
}

const styles = StyleSheet.create({ sheet: { position: 'absolute' }, flip: { transform: [{ scaleX: -1 }] } });
