import { J, type PoseFrame, type Side } from '../types';
import { jointAngle } from './body';

/** What the whole body did during one repetition. Angles in degrees, lengths as a share of the trunk. */
export interface Look {
  /** How much each joint moved: the side that moved more, and the one that moved less. */
  knee: number; kneeLess: number;
  hip: number; hipLess: number;
  elbow: number; elbowLess: number;
  arm: number; armLess: number;
  /** How high the arms got from the side of the body: 0 is down, 180 overhead. The higher and the lower arm. */
  armTop: number; armTopLess: number;
  /** How much the trunk tipped, and how upright it was at its most and at its least: 1 stands, 0 lies. */
  tip: number; upright: number; lying: number;
  /** How far the feet went apart and together again, to the sides and in all. */
  spread: number; stride: number;
  /** Share of the time that both hands were above the shoulders. */
  handsUp: number;
  /** The most that left and right hip, or knee, were apart at one moment. */
  uneven: number;
}

const SIDES: Side[] = ['left', 'right'];
const DEGREES = 180 / Math.PI;
/** The range without the wildest tenth on either end, because the tracker jumps now and then. */
const ends = (v: number[]): [number, number] => { const s = [...v].sort((a, b) => a - b), k = Math.floor(s.length * 0.06); return [s[k], s[s.length - 1 - k]]; };
const range = (v: number[]) => { const [low, high] = ends(v); return high - low; };

/** Reads the look of the body from the frames of one repetition. Null when there are too few to say anything. */
export function lookOf(frames: PoseFrame[]): Look | null {
  if (frames.length < 5) return null;
  const read = (joint: 'knee' | 'hip' | 'elbow' | 'shoulder') => SIDES.map((s) => frames.map((f) => jointAngle(f, joint, s)));
  const seen = (v: (number | null)[]) => v.filter((x): x is number => x !== null);
  const knee = read('knee'), hip = read('hip'), elbow = read('elbow'), shoulder = read('shoulder');
  const moved = (two: (number | null)[][]) => two.map(seen).map((v) => (v.length < 5 ? null : range(v)));
  const pair = (two: (number | null)[]): [number, number] | null => { const v = seen(two); return v.length ? [Math.max(...v), Math.min(...v)] : null; };
  const k = pair(moved(knee)), h = pair(moved(hip)), e = pair(moved(elbow)), a = pair(moved(shoulder));
  const top = pair(shoulder.map(seen).map((v) => (v.length < 5 ? null : ends(v)[1])));
  if (!k || !h || !e || !a || !top) return null;

  const uprights: number[] = [], tips: number[] = [], spread: number[] = [], stride: number[] = [];
  let up = 0;
  for (const f of frames) {
    const p = (i: number, c: number) => f.joints[i * 3 + c], mid = (l: number, r: number, c: number) => (p(l, c) + p(r, c)) / 2;
    const trunk = [0, 1, 2].map((c) => mid(J.leftShoulder, J.rightShoulder, c) - mid(J.leftHip, J.rightHip, c)), long = Math.hypot(...trunk);
    const across = [0, 1, 2].map((c) => p(J.leftHip, c) - p(J.rightHip, c)), wide = Math.hypot(...across), feet = [0, 1, 2].map((c) => p(J.leftAnkle, c) - p(J.rightAnkle, c));
    if (!(long > 0.1) || !(wide > 0.03)) continue;
    uprights.push(trunk[1] / long); tips.push(Math.acos(Math.min(1, Math.max(-1, trunk[1] / long))) * DEGREES);
    spread.push((feet[0] * across[0] + feet[1] * across[1] + feet[2] * across[2]) / wide / long); stride.push(Math.hypot(...feet) / long);
    if (p(J.leftWrist, 1) > p(J.leftShoulder, 1) && p(J.rightWrist, 1) > p(J.rightShoulder, 1)) up++;
  }
  if (uprights.length < 5) return null;
  const apart = (two: (number | null)[][]) => { const d = seen(two[0].map((l, i) => (l === null || two[1][i] === null ? null : Math.abs(l - two[1][i]!)))); return d.length < 5 ? 0 : ends(d)[1]; };
  const [lying, upright] = ends(uprights);
  return {
    knee: k[0], kneeLess: k[1], hip: h[0], hipLess: h[1], elbow: e[0], elbowLess: e[1], arm: a[0], armLess: a[1], armTop: top[0], armTopLess: top[1],
    tip: range(tips), upright, lying, spread: range(spread), stride: ends(stride)[1], handsUp: up / frames.length, uneven: Math.max(apart(hip), apart(knee)),
  };
}
