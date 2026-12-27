import { J, type PoseFrame } from '../types';

/**
 * A body from a few choices: where the hips, hands and feet are and which way the back leans. Knees and elbows follow by themselves.
 * Everybody faces +z, their left is +x, y is up. Metres. Nobody did these movements, so nothing is measured from them.
 */
export type V = [number, number, number];
/** Mario's athlete, for a height of 1.684 m. */
const REST = 1.684, L = { upper: 0.2845, fore: 0.2333, hand: 0.107, thigh: 0.4499, shin: 0.3819, trunk: 0.4503, hip: 0.092, shoulder: 0.166 };
/** Left and right little finger in the list of 33 joints. */
const PINKY = [17, 18];

export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V): V => mul(a, 1 / (Math.hypot(...a) || 1));
export const mix = (a: V, b: V, k: number): V => add(mul(a, 1 - k), b, k);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const rad = (d: number) => (d * Math.PI) / 180;
export const UP: V = [0, 1, 0], DOWN: V = [0, -1, 0], AHEAD: V = [0, 0, 1], LEFT: V = [1, 0, 0];

export interface Leg { ankle: V; /** From heel to toes. */ toes: V; /** Out of the top of the foot. */ top: V; /** Which way the knee points. */ knee: V }
export interface Arm { wrist: V; /** Which way the elbow points. */ elbow: V; fingers: V; /** Out of the palm. */ palm: V }
export interface Body {
  hips: V;
  /** Up the back. */
  up: V;
  /** The player's left, at the hips and at the shoulders. */
  left?: V; chestLeft?: V;
  /** Left first, then right. An arm can be worked out from its own shoulder. */
  legs: [Leg, Leg]; arms: [Arm | ((shoulder: V) => Arm), Arm | ((shoulder: V) => Arm)];
  face?: V;
  /** Raised arms lift the shoulders: 0 to 1. */
  shrug?: number;
}

/** Sizes for one player. */
export const sizes = (cm: number) => { const S = cm / 100 / REST; return { S, thigh: L.thigh * S, shin: L.shin * S, trunk: L.trunk * S, hip: L.hip * S, shoulder: L.shoulder * S, upper: L.upper * S, fore: L.fore * S, hand: L.hand * S, /** Ankle above the floor in a standing foot. */ ankle: 0.07 * S }; };
export type Sizes = ReturnType<typeof sizes>;

/** The middle joint of a limb that bends toward `pole`. */
function bend(from: V, to: V, a: number, b: number, pole: V): [mid: V, end: V] {
  const d = add(to, from, -1), far = Math.hypot(...d), len = Math.min(far, (a + b) * 0.9995), dir = unit(d);
  const x = (a * a - b * b + len * len) / (2 * len), y = Math.sqrt(Math.max(0, a * a - x * x));
  return [add(add(from, dir, x), unit(add(pole, dir, -dot(pole, dir))), y), add(from, dir, len)];
}

/** A foot whose toes stand on the floor. `at` is under the ankle, `out` turns the toes to the side, `lift` raises the heel, in degrees. */
export function foot(z: Sizes, x: number, at: number, out = 0, lift = 0, y = 0, knee?: V): Leg {
  const f: V = [Math.sin(rad(out)), 0, Math.cos(rad(out))], c = Math.cos(rad(lift)), s = Math.sin(rad(lift)), toes = add(mul(f, c), UP, -s), top = add(mul(UP, c), f, s);
  const tip: V = [x + f[0] * 0.174 * z.S, 0.012 * z.S + y, at + f[2] * 0.174 * z.S];
  return { ankle: add(add(tip, toes, -0.174 * z.S), top, 0.058 * z.S), toes, top, knee: knee ?? f };
}

/** An arm from angles in degrees. raise: 0 hangs, 90 is level, 180 points up. out: 0 is to the front, 90 to the side. elbow: 180 is straight. */
export function reach(z: Sizes, side: 1 | -1, up: V, left: V, a: { raise: number; out?: number; elbow?: number; /** Where the forearm folds to. */ fold?: V; palm?: V; /** Hand bent back from the forearm. */ cock?: number }) {
  const ahead = cross(left, up), r = rad(a.raise), o = rad(a.out ?? 0), e = Math.PI - rad(a.elbow ?? 172);
  const u = add(mul(up, -Math.cos(r)), add(mul(ahead, Math.cos(o)), left, side * Math.sin(o)), Math.sin(r)), want = a.fold ?? add(mul(ahead, Math.cos(r)), up, Math.sin(r) + 0.001);
  const w = unit(add(want, u, -dot(want, u))), f = add(mul(u, Math.cos(e)), w, Math.sin(e));
  const face = a.palm ?? mul(left, -side), palm = unit(add(face, f, -dot(face, f))), c = rad(a.cock ?? 0), fingers = add(mul(f, Math.cos(c)), palm, -Math.sin(c));
  return (s: V): Arm => ({ wrist: add(add(s, u, z.upper), f, z.fore), elbow: u, fingers, palm: unit(add(palm, fingers, -dot(palm, fingers))) });
}

/** How high the hips are above the ankles when the knees have this angle and the hips stand `off` metres beside the ankles. */
export const legHeight = (z: Sizes, knee: number, off = 0) => Math.sqrt(Math.max(0.0001, z.thigh ** 2 + z.shin ** 2 - 2 * z.thigh * z.shin * Math.cos(rad(knee)) - off * off));
/** The same for a bent arm: how far the wrist is from the shoulder. */
export const armLength = (z: Sizes, elbow: number) => Math.sqrt(z.upper ** 2 + z.fore ** 2 - 2 * z.upper * z.fore * Math.cos(rad(elbow)));

/** Turns the choices into the 33 joints. `t` is in milliseconds. */
export function puppet(z: Sizes, b: Body, t: number): PoseFrame {
  const { S } = z, joints = new Array<number>(99).fill(0), put = (i: number, p: V) => { joints[i * 3] = p[0]; joints[i * 3 + 1] = p[1]; joints[i * 3 + 2] = p[2]; };
  const left = unit(b.left ?? LEFT), wide = unit(b.chestLeft ?? left), up = unit(b.up), chest = add(b.hips, up, z.trunk), feet: number[] = [];
  b.legs.forEach((l, i) => {
    const hip = add(b.hips, left, (i ? -1 : 1) * z.hip), [knee, ankle] = bend(hip, l.ankle, z.thigh, z.shin, l.knee), toes = unit(l.toes), top = unit(add(l.top, toes, -dot(l.top, toes)));
    const heel = add(add(ankle, toes, -0.042 * S), top, -0.048 * S), toe = add(add(ankle, toes, 0.174 * S), top, -0.058 * S);
    put(J.leftHip + i, hip); put(J.leftKnee + i, knee); put(J.leftAnkle + i, ankle); put(J.leftHeel + i, heel); put(J.leftFoot + i, toe); feet.push(heel[1], toe[1]);
  });
  b.arms.forEach((a, i) => {
    const s = add(add(chest, wide, (i ? -1 : 1) * z.shoulder), up, 0.05 * S * (b.shrug ?? 0)), arm = typeof a === 'function' ? a(s) : a, [elbow, wrist] = bend(s, arm.wrist, z.upper, z.fore, arm.elbow);
    const fingers = unit(arm.fingers), palm = unit(add(arm.palm, fingers, -dot(arm.palm, fingers))), thumb = i ? cross(fingers, palm) : cross(palm, fingers), tip = add(wrist, fingers, z.hand);
    put(J.leftShoulder + i, s); put(J.leftElbow + i, elbow); put(J.leftWrist + i, wrist); put(J.leftIndex + i, add(tip, thumb, 0.03 * S)); put(PINKY[i], add(tip, thumb, -0.03 * S));
  });
  // The neck follows the back, and the face looks where it is asked to.
  const ahead = cross(wide, up), look = unit(b.face ?? ahead), crown = unit(add(add(up, ahead, 0.12), look, -dot(add(up, ahead, 0.12), look))), ear = cross(crown, look), ears = add(add(add(chest, up, 0.09 * S), crown, 0.137 * S), look, 0.033 * S);
  put(J.leftEar, add(ears, ear, 0.091 * S)); put(J.rightEar, add(ears, ear, -0.091 * S)); put(J.nose, add(add(ears, look, 0.139 * S), crown, -0.033 * S));
  return { t, joints, footHeight: Math.max(0, Math.min(...feet) - 0.012 * S) };
}
