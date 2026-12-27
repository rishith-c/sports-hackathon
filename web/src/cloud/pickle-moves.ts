import { J, type PoseFrame } from '../types';

/**
 * Two made-up pickleball movements for a right-hander: a soft dink and an underhand serve. Nobody did them, and nothing is
 * measured from them. As in moves.ts, x points at the target, y up and z to the player's right, in metres. The ball follows
 * a plain throw without air, so a real one lands a little shorter.
 */

type V = [number, number, number];
const RAD = Math.PI / 180, G = 9.81, LEFT_PINKY = 17, RIGHT_PINKY = 18;
// The model's own lengths, as in moves.ts.
const THIGH = 0.3968, SHIN = 0.4308, TRUNK = 0.508, UPPER = 0.2506, FORE = 0.2515, HEEL = 0.0771, TOE = 0.186;
/** The rig's size for a body with these lengths. */
const SIZE = 0.966;
export const BALL = 0.037;
/** Height of the net in the middle, and the no-volley line on each side of it. */
export const NET = 0.864, KITCHEN = 2.134;
/** How the paddle lies in the hand, in metres: across the palm toward the thumb, `tilt` degrees toward the fingers. */
export const HOLD = { along: 0.078, off: 0.0285, tilt: 32, butt: 0.056, face: 0.285, thick: 0.014 };

const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V, b: V): V => add(a, b, -1), dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD);

interface Foot { toe: [number, number]; turn: number }
/** Angles in degrees. Arms: -90 hangs, 0 points ahead, -140 is swung behind. `out` is away from the body. */
interface Key {
  t: number; hip: V; lean: number;
  /** Shoulders turned to the right, and the hips with them by half. */
  twist: number;
  arm: number; out: number; elbow: number;
  /** Where the paddle faces: up from level, and to the right of the target. `drop` lets its head hang toward the little finger. */
  up: number; side: number; drop: number;
  left: number; leftOut: number; leftElbow: number;
  /** How far the back heel comes up. The toes stay down. */
  heel: number; look: number;
}

/** Smooth through every key with no overshoot, as in moves.ts. */
function mix(keys: Key[], t: number, get: (k: Key) => number) {
  const n = keys.length;
  if (t <= keys[0].t) return get(keys[0]);
  if (t >= keys[n - 1].t) return get(keys[n - 1]);
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const slope = (k: number) => (get(keys[k + 1]) - get(keys[k])) / (keys[k + 1].t - keys[k].t);
  const tangent = (k: number) => {
    if (k === 0 || k === n - 1) return 0;
    const a = slope(k - 1), b = slope(k);
    if (a * b <= 0) return 0;
    const p = keys[k].t - keys[k - 1].t, q = keys[k + 1].t - keys[k].t;
    return (3 * (p + q)) / ((2 * q + p) / a + (q + 2 * p) / b);
  };
  const h = keys[i + 1].t - keys[i].t, u = (t - keys[i].t) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * get(keys[i]) + (u3 - 2 * u2 + u) * h * tangent(i) + (3 * u2 - 2 * u3) * get(keys[i + 1]) + (u3 - u2) * h * tangent(i + 1);
}

/** The joint between two bones, bent toward `to`. */
function bend(a: V, b: V, l1: number, l2: number, to: V): V {
  const d = sub(b, a), r = Math.min(Math.hypot(...d), (l1 + l2) * 0.9995), e = unit(d), along = (l1 * l1 - l2 * l2 + r * r) / (2 * r);
  return add(add(a, e, along), unit(add(to, e, -dot(to, e))), Math.sqrt(Math.max(0, l1 * l1 - along * along)));
}

function frame(keys: Key[], feet: { left: Foot; right: Foot }, t: number): PoseFrame {
  const get = (f: (k: Key) => number) => mix(keys, t, f), joints = new Array<number>(99).fill(0);
  const put = (i: number, p: V) => { joints[i * 3] = p[0]; joints[i * 3 + 1] = p[1]; joints[i * 3 + 2] = p[2]; };
  const hip: V = [get((k) => k.hip[0]), get((k) => k.hip[1]), get((k) => k.hip[2])], lean = get((k) => k.lean), twist = get((k) => k.twist);
  const ahead = (d: number): V => [cos(d), 0, sin(d)], right = (d: number): V => [-sin(d), 0, cos(d)];
  const chest = add(hip, [sin(lean), cos(lean), 0], TRUNK), F = ahead(twist), R = right(twist);
  const swing = (up: number, out: number, k: number): V => add(add([0, cos(out) * sin(up), 0], F, cos(out) * cos(up)), R, k * sin(out));

  // Legs: the toes stay where they stand.
  for (const [k, foot, hipJ, kneeJ, ankleJ, heelJ, toeJ, lift] of [
    [-1, feet.left, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot, 0], [1, feet.right, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot, get((q) => q.heel)],
  ] as const) {
    const f = ahead(foot.turn), toe: V = [foot.toe[0], 0, foot.toe[1]], back = (along: number, high: number): V => add(add(toe, f, -along * cos(lift) + high * sin(lift)), [0, 1, 0], high * cos(lift) + along * sin(lift));
    const h = add(hip, right(twist / 2), k * 0.095), ankle = back(TOE, HEEL);
    put(hipJ, h); put(ankleJ, ankle); put(kneeJ, bend(h, ankle, THIGH, SHIN, f)); put(heelJ, back(0.25, 0)); put(toeJ, toe);
  }

  // The left arm keeps the balance or holds the ball, palm up.
  const ls = add(chest, R, -0.2), l1 = get((k) => k.left), lo = get((k) => k.leftOut), l2 = l1 + get((k) => k.leftElbow), le = add(ls, swing(l1, lo, -1), UPPER), ld = swing(l2, lo * 0.4, -1), lw = add(le, ld, FORE);
  const lt = unit(cross(ld, cross([0, 1, 0], ld)).map((v) => -v * 0.5) as V), side = unit(add(add(R, ld, -dot(R, ld)), lt, 0));
  put(J.leftShoulder, ls); put(J.leftElbow, le); put(J.leftWrist, lw); put(J.leftIndex, add(add(lw, ld, 0.095), side, -0.033)); put(LEFT_PINKY, add(add(lw, ld, 0.09), side, 0.033));

  // The right arm swings from the shoulder. The hand turns so that the paddle faces where it should, and the rest is the wrist.
  const rs = add(chest, R, 0.2), a1 = get((k) => k.arm), out = get((k) => k.out), re = add(rs, swing(a1, out, 1), UPPER), d = swing(a1 + get((k) => k.elbow), out, 1), rw = add(re, d, FORE);
  const up = get((k) => k.up), at = get((k) => k.side), palm: V = [cos(up) * cos(at), sin(up), cos(up) * sin(at)], flat = unit(add(d, palm, -dot(d, palm))), over = cross(flat, palm), drop = get((k) => k.drop);
  const fingers = add([flat[0] * cos(drop), flat[1] * cos(drop), flat[2] * cos(drop)], over, -sin(drop)), thumb = cross(fingers, palm);
  put(J.rightShoulder, rs); put(J.rightElbow, re); put(J.rightWrist, rw); put(J.rightIndex, add(add(rw, fingers, 0.095), thumb, 0.033)); put(RIGHT_PINKY, add(add(rw, fingers, 0.09), thumb, -0.033));

  const neck = add(chest, [sin(lean * 0.7), cos(lean * 0.7), 0], 0.2), look = get((k) => k.look), face = twist * 0.3;
  put(J.leftEar, add(neck, right(face), -0.075)); put(J.rightEar, add(neck, right(face), 0.075)); put(J.nose, add(add(neck, ahead(face), 0.1 * cos(look)), [0, 1, 0], -0.1 * sin(look)));
  return { t: t * 1000, joints, footHeight: 0 };
}

/** Where the paddle is in a frame: the middle of its face, the way it points and the way it faces. */
export function paddleAt(f: PoseFrame): { at: V; axis: V; face: V } {
  const p = (i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]], w = p(J.rightWrist), a = p(J.rightIndex), b = p(RIGHT_PINKY);
  const fingers = unit(sub([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], w)), face = unit(cross(sub(a, b), fingers)), thumb = cross(fingers, face);
  const axis = add([thumb[0] * cos(HOLD.tilt), thumb[1] * cos(HOLD.tilt), thumb[2] * cos(HOLD.tilt)], fingers, sin(HOLD.tilt));
  return { at: add(add(add(w, fingers, HOLD.along * SIZE), face, HOLD.off * SIZE), axis, (HOLD.face - HOLD.butt) * SIZE), axis, face };
}

/** One movement, over and over. Times are in milliseconds. */
export interface Sample {
  length: number;
  /** When the paddle meets the ball. */
  hit: number;
  /** How far ahead of the player's toes the net stands. */
  net: number;
  pose(t: number): PoseFrame;
  /** The middle of the ball, or null when it is not there. */
  ball(t: number): V | null;
}

/** Position on a throw, `s` seconds after it was at `from` with this speed. */
const thrown = (from: V, v: V, s: number): V => [from[0] + v[0] * s, from[1] + v[1] * s - (G / 2) * s * s, from[2] + v[2] * s];
/** A throw that peaks at `top` and comes down on the floor at `x`, `z`. */
function shot(from: V, top: number, x: number, z: number) {
  const vy = Math.sqrt(2 * G * (top - from[1])), T = vy / G + Math.sqrt((2 * (top - BALL)) / G);
  return { v: [(x - from[0]) / T, vy, (z - from[2]) / T] as V, T };
}
/** The hop after it lands. */
const hop = (from: V, v: V, T: number, s: number): V => { const at = thrown(from, v, T); return thrown([at[0], BALL, at[2]], [v[0] * 0.7, (G * T - v[1]) * 0.62, v[2] * 0.7], s); };

/** The arm goes through the angles the counter looks for, and is fastest at the hit. */
export const DINK_KEYS: Key[] = [
  { t: 0, hip: [-0.33, 0.745, 0], lean: 32, twist: 4, arm: -70, out: 12, elbow: 50, up: 26, side: 4, drop: 8, left: -52, leftOut: 20, leftElbow: 62, heel: 0, look: 8 },
  { t: 0.62, hip: [-0.36, 0.705, 0.02], lean: 37, twist: 9, arm: -88, out: 13, elbow: 49, up: 9, side: 5, drop: 12, left: -44, leftOut: 26, leftElbow: 56, heel: 0, look: 22 },
  { t: 0.94, hip: [-0.365, 0.695, 0.02], lean: 38, twist: 9, arm: -90, out: 13, elbow: 50, up: 7, side: 4, drop: 13, left: -42, leftOut: 26, leftElbow: 54, heel: 0, look: 28 },
  { t: 1.05, hip: [-0.342, 0.704, 0.017], lean: 37, twist: 6, arm: -75.5, out: 11, elbow: 52.5, up: 22.5, side: -1, drop: 12, left: -44, leftOut: 24, leftElbow: 56, heel: 0, look: 24 },
  { t: 1.1, hip: [-0.33, 0.71, 0.015], lean: 36, twist: 5, arm: -65, out: 11, elbow: 55, up: 34, side: -2, drop: 12, left: -44, leftOut: 24, leftElbow: 56, heel: 0, look: 24 },
  { t: 1.15, hip: [-0.32, 0.716, 0.01], lean: 35, twist: 4, arm: -55.5, out: 11, elbow: 58.5, up: 45, side: -3, drop: 12, left: -44, leftOut: 24, leftElbow: 56, heel: 0, look: 24 },
  { t: 1.36, hip: [-0.3, 0.735, 0], lean: 33, twist: 0, arm: -45, out: 8, elbow: 65, up: 62, side: -4, drop: 8, left: -50, leftOut: 20, leftElbow: 58, heel: 0, look: 8 },
  { t: 1.56, hip: [-0.3, 0.745, 0], lean: 32, twist: 0, arm: -44, out: 8, elbow: 64, up: 62, side: -4, drop: 8, left: -51, leftOut: 20, leftElbow: 59, heel: 0, look: 6 },
  { t: 2.3, hip: [-0.33, 0.745, 0], lean: 32, twist: 4, arm: -70, out: 12, elbow: 50, up: 26, side: 4, drop: 8, left: -52, leftOut: 20, leftElbow: 62, heel: 0, look: 8 },
];
export const SERVE_KEYS: Key[] = [
  { t: 0, hip: [-0.29, 0.825, 0.02], lean: 10, twist: 22, arm: -72, out: 6, elbow: 34, up: 20, side: 8, drop: 18, left: -48, leftOut: -28, leftElbow: 40, heel: 0, look: 8 },
  { t: 0.4, hip: [-0.31, 0.82, 0.03], lean: 12, twist: 28, arm: -98, out: 7, elbow: 20, up: -4, side: 10, drop: 18, left: -44, leftOut: -34, leftElbow: 36, heel: 0, look: 14 },
  { t: 0.94, hip: [-0.31, 0.805, 0.03], lean: 15, twist: 36, arm: -142, out: 9, elbow: 10, up: -54, side: 12, drop: 20, left: -40, leftOut: -34, leftElbow: 34, heel: 0, look: 22 },
  { t: 1.2, hip: [-0.18, 0.795, 0], lean: 14, twist: 10, arm: -68, out: -4, elbow: 14, up: 37, side: 0, drop: 22, left: -50, leftOut: 6, leftElbow: 34, heel: 7, look: 22 },
  { t: 1.42, hip: [-0.12, 0.82, -0.01], lean: 10, twist: -16, arm: 14, out: -9, elbow: 40, up: 122, side: -8, drop: 8, left: -70, leftOut: 14, leftElbow: 30, heel: 14, look: 2 },
  { t: 1.8, hip: [-0.12, 0.825, -0.01], lean: 7, twist: -20, arm: 30, out: -12, elbow: 48, up: 142, side: -10, drop: 6, left: -76, leftOut: 14, leftElbow: 28, heel: 14, look: -2 },
  { t: 3, hip: [-0.29, 0.825, 0.02], lean: 10, twist: 22, arm: -72, out: 6, elbow: 34, up: 20, side: 8, drop: 18, left: -48, leftOut: -28, leftElbow: 40, heel: 0, look: 8 },
];
const PARALLEL = { left: { toe: [0, -0.23] as [number, number], turn: -12 }, right: { toe: [0, 0.23] as [number, number], turn: 12 } };
const STAGGERED = { left: { toe: [0, -0.1] as [number, number], turn: 8 }, right: { toe: [-0.38, 0.15] as [number, number], turn: 38 } };

/** Where the ball is when it is hit: resting on the middle of the face. */
const contact = (keys: Key[], feet: typeof PARALLEL, t: number): V => { const p = paddleAt(frame(keys, feet, t)); return add(p.at, p.face, BALL + (HOLD.thick / 2) * SIZE); };

function dink(): Sample {
  const hit = 1.1, length = 2300, net = KITCHEN + 0.05, C = contact(DINK_KEYS, PARALLEL, hit), out = shot(C, 1.15, net + 1.35, C[2] - 0.2);
  // It comes over the net softly, bounces in front of the player and is just past the top of its hop.
  const down = 0.1, up = Math.sqrt((2 * (C[1] + (G / 2) * down * down - BALL)) / G), vx = -1.6, land: V = [C[0] - vx * (up + down), BALL, C[2]], fall = Math.sqrt((2 * (1.08 - BALL)) / G);
  return {
    length, hit: hit * 1000, net, pose: (t) => frame(DINK_KEYS, PARALLEL, (t % length) / 1000),
    ball(t) {
      const s = (t % length) / 1000 - hit, bounce = -(up + down);
      if (s >= 0) return s < out.T ? thrown(C, out.v, s) : hop(C, out.v, out.T, Math.min(s - out.T, 0.36));
      if (s >= bounce) return thrown(land, [vx, G * up, 0], s - bounce);
      const b = s - bounce;
      return b > -fall - 0.2 ? thrown([land[0], BALL, land[2]], [vx * 1.4, -G * fall, 0], b) : null;
    },
  };
}

function serve(): Sample {
  const hit = 1.2, let_go = 0.92, length = 3000, net = 6.76, C = contact(SERVE_KEYS, STAGGERED, hit), out = shot(C, 1.95, net + 5, C[2]);
  /** On the palm of the left hand. */
  const held = (s: number): V => { const f = frame(SERVE_KEYS, STAGGERED, s).joints, p = (i: number): V => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]], w = p(J.leftWrist), m = p(J.leftIndex).map((v, i) => (v + p(LEFT_PINKY)[i]) / 2) as V; return add(add(w, sub(m, w), 0.95), [0, 1, 0], 0.05); };
  const from = held(let_go), T = hit - let_go, v: V = [(C[0] - from[0]) / T, (C[1] - from[1]) / T + (G / 2) * T, (C[2] - from[2]) / T];
  return {
    length, hit: hit * 1000, net, pose: (t) => frame(SERVE_KEYS, STAGGERED, (t % length) / 1000),
    ball(t) {
      const s = (t % length) / 1000;
      if (s < let_go) return held(s);
      if (s < hit) return thrown(from, v, s - let_go);
      const u = s - hit;
      return u < out.T ? thrown(C, out.v, u) : hop(C, out.v, out.T, Math.min(u - out.T, 0.4));
    },
  };
}

export const PICKLEBALL = { dink: dink(), serve: serve() };
