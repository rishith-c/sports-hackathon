import { J } from '../types';
import { move } from './moves';

/** How the athlete stands on a plate, turns, and jumps to the next one. In his own frame: +x ahead, +z to his right, toes at 0. */

type V = [number, number, number];
const LONG = 2.33; // what the broad jump in moves.ts covers
/** From the tips of the shoes back to the middle of the feet, which stands on the middle of a plate. */
export const MID = 0.125;

const get = (j: number[], i: number): V => [j[i * 3], j[i * 3 + 1], j[i * 3 + 2]];
const put = (j: number[], i: number, v: V) => { j[i * 3] = v[0]; j[i * 3 + 1] = v[1]; j[i * 3 + 2] = v[2]; };
const add = (a: V, b: V, s = 1): V => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const spin = (v: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s]; };
export const soft = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** How far t has come between a and b, eased. */
export const part = (t: number, a: number, b: number) => soft((t - a) / (b - a));

const STAND = move('broadjump', 0).joints;
const SIDES = [
  { z: -1, shoulder: J.leftShoulder, elbow: J.leftElbow, wrist: J.leftWrist, hand: [J.leftIndex, 17], hip: J.leftHip, knee: J.leftKnee, ankle: J.leftAnkle, foot: [J.leftAnkle, J.leftHeel, J.leftFoot] },
  { z: 1, shoulder: J.rightShoulder, elbow: J.rightElbow, wrist: J.rightWrist, hand: [J.rightIndex, 18], hip: J.rightHip, knee: J.rightKnee, ankle: J.rightAnkle, foot: [J.rightAnkle, J.rightHeel, J.rightFoot] },
];
const HEAD = [J.nose, J.leftEar, J.rightEar], ABOVE = [...HEAD, ...SIDES.flatMap((s) => [s.shoulder, s.elbow, s.wrist, ...s.hand])];
const far = (a: number, b: number) => len(add(get(STAND, b), get(STAND, a), -1));
const THIGH = far(J.leftHip, J.leftKnee), SHIN = far(J.leftKnee, J.leftAnkle), UPPER = far(J.leftShoulder, J.leftElbow), FORE = far(J.leftElbow, J.leftWrist);
const centre = (j: number[], a: number, b: number): V => add(get(j, a), get(j, b)).map((v) => v / 2) as V;
const TRUNK = len(add(centre(STAND, J.leftShoulder, J.rightShoulder), centre(STAND, J.leftHip, J.rightHip), -1));

/** Bends the knee so both bones keep their length. The knee points where the foot points. */
function bend(j: number[], s: (typeof SIDES)[number]) {
  const hip = get(j, s.hip), ankle = get(j, s.ankle), d = add(ankle, hip, -1), r = Math.min(len(d), (THIGH + SHIN) * 0.9995), dir = d.map((v) => v / len(d)) as V;
  const toe = add(get(j, s.foot[2]), get(j, s.foot[1]), -1), ahead: V = [toe[0] + 0.12, 0.05, toe[2]], pole = add(ahead, dir, -dot(ahead, dir)), n = len(pole) || 1;
  const along = (THIGH ** 2 - SHIN ** 2 + r * r) / (2 * r), out = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2));
  put(j, s.knee, add(add(hip, dir, along), pole, out / n));
}

const BROAD = [0, 0.5, 1, 1.32, 1.82, 2.08, 3.1], HIGH = [0, 0.35, 0.8, 1.12, 1.72, 2.01, 2.95];
const mixed = (k: number) => BROAD.map((b, i) => HIGH[i] + (b - HIGH[i]) * k);
/** Moments of a jump of `far` metres, in seconds: arms up, lowest, off the floor, down again, sunk in, standing. */
export function times(farAway: number) { const [, arms, dip, off, land, sunk, end] = mixed(farAway / LONG); return { arms, dip, off, land, sunk, end }; }

/** A two-foot jump of `far` metres at time t: the full broad jump and a jump straight up, mixed by how far it has to go. */
export function hop(t: number, farAway: number): number[] {
  const k = Math.min(1, farAway / LONG), at = mixed(k);
  let i = 0;
  while (i < at.length - 2 && t > at[i + 1]) i++;
  const u = Math.min(1, Math.max(0, (t - at[i]) / (at[i + 1] - at[i])));
  const a = move('broadjump', (BROAD[i] + (BROAD[i + 1] - BROAD[i]) * u) * 1000).joints, b = move('highjump', (HIGH[i] + (HIGH[i + 1] - HIGH[i]) * u) * 1000).joints;
  const j = a.map((v, n) => b[n] + (v - b[n]) * k);
  // Mixing shortens the bones a little, so they get their length back from the hips outward.
  const hips = centre(j, J.leftHip, J.rightHip), chest = centre(j, J.leftShoulder, J.rightShoulder), up = add(chest, hips, -1), grow = TRUNK / len(up) - 1;
  for (const n of ABOVE) put(j, n, add(get(j, n), up, grow));
  for (const s of SIDES) {
    const stretch = (from: number, to: number, long: number, rest: number[]) => { const d = add(get(j, to), get(j, from), -1), more = long / len(d) - 1; for (const n of rest) put(j, n, add(get(j, n), d, more)); };
    stretch(s.shoulder, s.elbow, UPPER, [s.elbow, s.wrist, ...s.hand]); stretch(s.elbow, s.wrist, FORE, [s.wrist, ...s.hand]);
    bend(j, s);
  }
  return j;
}

/** What is added to a pose. All of it fades with `calm`, which is 1 at rest and 0 in a jump. */
export interface Ease {
  calm: number;
  /** Seconds, for the breath. */
  t: number;
  /** -1 stands on the left leg, 1 on the right. */
  weight: number;
  /** Where he looks, from straight ahead: to his left and up, in radians. */
  look: [number, number];
  /** Each foot, left then right: turned about the middle of the plate, lifted, and set ahead. */
  feet: { turn: number; lift: number; ahead: number }[];
}

export function ease(from: number[], e: Ease): number[] {
  const j = [...from], c = e.calm, hips = centre(j, J.leftHip, J.rightHip), breath = Math.sin(e.t * 1.65) * c, w = e.weight * c;
  const [yaw, pitch] = e.look;
  // Breath lifts the ribs, and the whole upper body turns a little with the head.
  for (const n of ABOVE) {
    const p = add(get(j, n), hips, -1), high = Math.min(1, Math.max(0, p[1] / TRUNK));
    p[1] += 0.0055 * breath; p[0] += 0.004 * breath * high;
    // Shoulders tip against the hips.
    p[1] += -0.05 * w * p[2]; p[2] += w * (0.03 - 0.02 * high);
    put(j, n, add(hips, spin(p, yaw * 0.24)));
  }
  for (const s of SIDES) {
    // The arms float a little away from the ribs as they fill.
    const free = 0.006 * breath + 0.012 * c; for (const n of [s.elbow, s.wrist, ...s.hand]) j[n * 3 + 2] += s.z * free;
    put(j, s.hip, add(get(j, s.hip), [0, 0.09 * w * s.z * 0.12 - 0.006 * Math.abs(w) - 0.006 * c, 0.03 * w]));
  }
  const neck = add(centre(j, J.leftShoulder, J.rightShoulder), [0.01, 0.1, 0]), more = yaw * 0.76;
  for (const n of HEAD) {
    const p = spin(add(get(j, n), neck, -1), more), side = [Math.cos(yaw), Math.sin(yaw)], out = p[0] * side[0] - p[2] * side[1], cp = Math.cos(pitch), sp = Math.sin(pitch);
    const o2 = out * cp - p[1] * sp, y2 = p[1] * cp + out * sp;
    put(j, n, add(neck, [p[0] + (o2 - out) * side[0], y2, p[2] - (o2 - out) * side[1]]));
  }
  SIDES.forEach((s, i) => {
    const f = e.feet[i];
    for (const n of s.foot) { const p = get(j, n); put(j, n, add(spin([p[0] + MID + f.ahead, p[1], p[2]], f.turn), [-MID, f.lift, 0])); }
    bend(j, s);
  });
  return j;
}

/** At rest the feet are not quite level and the toes point out a little. */
export const REST = [{ turn: 0.2, ahead: 0.035 }, { turn: -0.24, ahead: -0.03 }];

/** Turning on the spot: u from 0 to 1. One foot steps round, then the other, the body between them. */
export function turning(u: number, by: number, from: { turn: number; ahead: number }[], to: { turn: number; ahead: number }[]) {
  const body = by * soft(u), first = by > 0 ? 0 : 1;
  const feet = [0, 1].map((i) => {
    const v = Math.min(1, Math.max(0, i === first ? (u - 0.02) / 0.52 : (u - 0.46) / 0.52)), s = soft(v);
    return { turn: by * s - body + from[i].turn + (to[i].turn - from[i].turn) * s, ahead: from[i].ahead + (to[i].ahead - from[i].ahead) * s, lift: 0.055 * Math.sin(Math.PI * v) ** 2 };
  });
  return { body, feet };
}

/** The player as in a mirror: sides swapped, standing over the middle of the plate. `home` is where he usually stands. */
export function mirror(j: number[], home: V): number[] {
  const out = new Array<number>(99);
  for (let i = 0; i < 33; i++) {
    const k = i === 0 ? 0 : i < 7 ? (i < 4 ? i + 3 : i - 3) : i % 2 ? i + 1 : i - 1, p = get(j, k);
    put(out, i, [-(p[0] - home[0]), p[1], p[2] - home[2]]);
  }
  return out;
}
export const standsAt = (j: number[]): V => centre(j, J.leftAnkle, J.rightAnkle);
export const standing = () => [...STAND];
