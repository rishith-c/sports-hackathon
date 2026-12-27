import { J } from '../types';
import { standing } from '../cloud/trail-body';

/**
 * The boxer's body from a few numbers, so that any two poses can be mixed and no bone ever changes its length.
 * His own frame: +x to the opponent, +y up, feet on 0. The chest opens to +z, where the camera is, and the left hand leads.
 * `flip` makes the same pose for the one who looks the other way: right hand in front, chest still to the camera.
 */
export type V = [number, number, number];
/** x, y, z from the middle of the shoulders, then where the elbow points. */
type Hand = [number, number, number, number, number, number];
/** Ankle ahead and to the side, turned out, lifted, and how far the heel is up (radians). */
type Foot = [number, number, number, number, number];
export interface Pose {
  /** Middle of the hips. */
  hip: V;
  /** Hips and shoulders turned toward the camera. */
  turn: number; chest: number;
  /** Trunk ahead and to the camera side, one shoulder lower, head turned and nodding (down is more). */
  lean: number; tip: number; drop: number; look: number; nod: number;
  lead: Hand; rear: Hand; front: Foot; back: Foot;
}

const get = (j: number[], i: number): V => [j[i * 3], j[i * 3 + 1], j[i * 3 + 2]];
const put = (j: number[], i: number, v: V) => { j[i * 3] = v[0]; j[i * 3 + 1] = v[1]; j[i * 3 + 2] = v[2]; };
const add = (a: V, b: V, s = 1): V => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const yaw = (v: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]; };
const nod = (v: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[1] * s, v[1] * c - v[0] * s, v[2]]; };

const S = standing(), mid = (a: number, b: number) => add(get(S, a), get(S, b)).map((v) => v / 2) as V, far = (a: number, b: number) => len(add(get(S, b), get(S, a), -1));
export const THIGH = far(J.leftHip, J.leftKnee), SHIN = far(J.leftKnee, J.leftAnkle), UPPER = far(J.leftShoulder, J.leftElbow), FORE = far(J.leftElbow, J.leftWrist);
const HIPS = mid(J.leftHip, J.rightHip), CHEST = mid(J.leftShoulder, J.rightShoulder), TRUNK = len(add(CHEST, HIPS, -1)), HALF_HIP = far(J.leftHip, J.rightHip) / 2, HALF_SHOULDER = far(J.leftShoulder, J.rightShoulder) / 2;
const NECK = add(CHEST, [0.01, 0.1, 0]), HEAD = Array.from({ length: 11 }, (_, i) => add(get(S, i), NECK, -1));
const TOE = get(S, J.rightFoot), HEEL = add(get(S, J.rightHeel), TOE, -1), ANKLE = add(get(S, J.rightAnkle), TOE, -1);
HEEL[2] = 0; ANKLE[2] = 0;
export const ARM = UPPER + FORE;

export const STANCE: Pose = {
  hip: [-0.02, 0.83, 0.02], turn: 0.72, chest: 0.85, lean: 0.13, tip: 0, drop: 0, look: 0.16, nod: 0.12,
  lead: [0.36, 0.08, 0.0, -0.1, -1, -0.25], rear: [0.23, 0.07, 0.1, -0.15, -1, 0.45],
  front: [0.21, -0.1, 0.3, 0, 0.02], back: [-0.27, 0.13, 0.95, 0, 0.3],
};
export const like = (p: Partial<Pose>, of: Pose = STANCE): Pose => ({ ...of, ...p });

const between = (a: number, b: number, u: number) => a + (b - a) * u;
export function mix(a: Pose, b: Pose, u: number): Pose {
  if (u <= 0) return a; if (u >= 1) return b;
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as (keyof Pose)[]) { const x = a[k], y = b[k]; out[k] = typeof x === 'number' ? between(x, y as number, u) : x.map((v, i) => between(v, (y as number[])[i], u)); }
  return out as unknown as Pose;
}

const up = (p: Pose): V => unit([Math.sin(p.lean), Math.cos(p.lean) * Math.cos(p.tip), Math.sin(p.tip)]);
/** The middle of the shoulders in this pose. Hands are counted from here. */
export const chestOf = (p: Pose): V => add(p.hip, up(p), TRUNK);

/** Two bones from a to b, bent to where `pole` points. Gives the middle joint and the end, which may not reach b. */
function reach(a: V, b: V, one: number, two: number, pole: V): [V, V] {
  const d = add(b, a, -1), r = Math.min(Math.max(len(d), Math.abs(one - two) + 0.06), (one + two) * 0.995), dir = unit(d);
  const along = (one * one - two * two + r * r) / (2 * r), out = Math.sqrt(Math.max(0, one * one - along * along));
  let side = add(pole, dir, -dot(pole, dir)); if (len(side) < 1e-3) side = [0, 0, 1];
  return [add(add(a, dir, along), unit(side), out), add(a, dir, r)];
}

/** The 33 joints of a pose. */
export function build(p: Pose, flip = false): number[] {
  const j = new Array<number>(99).fill(0), hip: V = [...p.hip];
  const feet = [p.front, p.back].map(([x, z, turn, lift, heel]) => {
    const ankle0 = nod(ANKLE, heel), toe: V = add([x, TOE[1] + lift, z], yaw([-ANKLE[0], 0, 0], turn)), at = (v: V) => add(toe, yaw(nod(v, heel), turn));
    return { ankle: add(toe, yaw(ankle0, turn)), heel: at(HEEL), toe, ahead: yaw([1, 0, 0], turn) };
  });
  const rh = yaw([0, 0, HALF_HIP], p.turn), hips: V[] = [[-rh[0], 0, -rh[2]], rh], long = (THIGH + SHIN) * 0.992;
  // A leg is never too short: the hips come down until both feet reach the floor.
  feet.forEach((f, i) => { const dx = hip[0] + hips[i][0] - f.ankle[0], dz = hip[2] + hips[i][2] - f.ankle[2], flat = Math.min(long * 0.96, Math.hypot(dx, dz)); hip[1] = Math.min(hip[1], f.ankle[1] + Math.sqrt(long * long - flat * flat)); });
  const U = up(p), C = add(hip, U, TRUNK), r0 = yaw([0, p.drop, 1], p.chest), across = unit(add(r0, U, -dot(r0, U)));
  for (const [s, i, foot] of [[-1, 0, feet[0]], [1, 1, feet[1]]] as const) {
    const L = s < 0, h = add(hip, hips[i]), pole: V = [foot.ahead[0] + 0.1, 0.05, foot.ahead[2]], [knee, ankle] = reach(h, foot.ankle, THIGH, SHIN, pole), slip = add(ankle, foot.ankle, -1);
    put(j, L ? J.leftHip : J.rightHip, h); put(j, L ? J.leftKnee : J.rightKnee, knee); put(j, L ? J.leftAnkle : J.rightAnkle, ankle);
    put(j, L ? J.leftHeel : J.rightHeel, add(foot.heel, slip)); put(j, L ? J.leftFoot : J.rightFoot, add(foot.toe, slip));
    const hand = L ? p.lead : p.rear, shoulder = add(C, across, s * HALF_SHOULDER), want = add(C, [hand[0], hand[1], hand[2]]); want[1] = Math.max(0.14, want[1]);
    const [elbow, wrist] = reach(shoulder, want, UPPER, FORE, [hand[3], hand[4], hand[5]]), d = unit(add(wrist, elbow, -1)), ref: V = [-0.6, 0.8, 0], t = unit(add(ref, d, -dot(ref, d)));
    put(j, L ? J.leftShoulder : J.rightShoulder, shoulder); put(j, L ? J.leftElbow : J.rightElbow, elbow); put(j, L ? J.leftWrist : J.rightWrist, wrist);
    put(j, L ? J.leftIndex : J.rightIndex, add(add(wrist, d, 0.1), t, 0.02)); put(j, L ? 17 : 18, add(add(wrist, d, 0.09), t, -0.025)); put(j, L ? 21 : 22, add(add(wrist, d, 0.05), t, 0.05));
  }
  const neck = add(add(C, U, 0.1), [0.01, 0, 0]), tilt = p.nod + p.lean * 0.35;
  HEAD.forEach((v, i) => put(j, i, add(neck, yaw(nod(v, tilt), p.look))));
  return flip ? mirrored(j) : j;
}

/** Left and right swapped. */
export function mirrored(j: number[]): number[] {
  const out = new Array<number>(99);
  for (let i = 0; i < 33; i++) { const k = i === 0 ? 0 : i < 7 ? (i < 4 ? i + 3 : i - 3) : i % 2 ? i + 1 : i - 1; out[i * 3] = j[k * 3]; out[i * 3 + 1] = j[k * 3 + 1]; out[i * 3 + 2] = -j[k * 3 + 2]; }
  return out;
}

/** Where a fist that lands is: this far ahead of the feet's middle, at this height. */
const strike = (p: Pose, side: 'lead' | 'rear', at: V, pole: V): Pose => { const c = chestOf(p); return { ...p, [side]: [at[0] - c[0], at[1] - c[1], at[2] - c[2], ...pole] }; };

export interface Blow { kind: 'jab' | 'cross' | 'hook'; lead: boolean; big: boolean; /** How far the fist may go, so that it ends on the other body and not in it. */ gap: number; /** How high the other's head is. */ high: number; strength: number }

/** The moment the fist arrives. */
export function lands(b: Blow): Pose {
  const far1 = Math.min(1.08, Math.max(0.5, b.gap)), hard = 0.5 + 0.5 * b.strength, y = b.high;
  if (b.kind === 'hook') {
    if (b.lead) return strike(like({ hip: [0.13, 0.79, 0.02], turn: 1.05, chest: 1.3 + 0.35 * hard, lean: 0.2, tip: 0.04, look: 0.1, nod: 0.14, front: [0.3, -0.1, 0.9, 0, 0.55], back: [-0.25, 0.14, 1, 0, 0.2], rear: [0.17, 0.09, 0.16, -0.2, -1, 0.45] }), 'lead', [Math.min(far1, 0.92), y, 0.1], [0.05, 0.12, -1]);
    return strike(like({ hip: [0.12, 0.78, -0.02], turn: 0.25, chest: 1.25 - 1.9 * hard, lean: 0.18, look: 0.12, nod: 0.16, back: [-0.2, 0.15, 0.15, 0, 0.75], lead: [0.26, 0.1, -0.05, -0.1, -1, -0.3] }), 'rear', [Math.min(far1, 0.86), y, -0.02], [0.1, 0.35, 1]);
  }
  if (b.big && !b.lead) return strike(like({ hip: [0.26, 0.7, -0.02], turn: -0.25, chest: -0.95, lean: 0.4, tip: -0.05, look: 0.05, nod: 0.05, front: [0.42, -0.12, 0.2, 0, 0], back: [-0.42, 0.14, 0.05, 0, 0.85], lead: [-0.02, -0.06, -0.3, -1, -0.6, -0.5] }), 'rear', [far1, y - 0.02, 0.02], [0, -0.6, 0.8]);
  if (b.big) return strike(like({ hip: [0.24, 0.72, 0], turn: 0.5, chest: 1.55, lean: 0.36, look: 0.1, nod: 0.05, front: [0.44, -0.1, 0.2, 0, 0], back: [-0.4, 0.15, 0.8, 0, 0.55], rear: [0.02, 0.0, 0.26, -0.6, -1, 0.5] }), 'lead', [far1, y, -0.02], [0, -0.8, -0.6]);
  if (b.lead) return strike(like({ hip: [0.09, 0.81, 0.01], turn: 0.85, chest: 1.15 + 0.2 * hard, lean: 0.15 + 0.1 * hard, look: 0.12, nod: 0.12, front: [0.31, -0.1, 0.25, 0, 0], back: [-0.27, 0.13, 0.9, 0, 0.45], rear: [0.2, 0.1, 0.12, -0.2, -1, 0.45] }), 'lead', [far1, y, -0.02], [0, -1, -0.35]);
  return strike(like({ hip: [0.12, 0.8, -0.01], turn: 0.1, chest: -0.35 - 0.35 * hard, lean: 0.2 + 0.1 * hard, look: 0.1, nod: 0.12, front: [0.26, -0.11, 0.25, 0, 0], back: [-0.28, 0.13, 0.25, 0, 0.7], lead: [0.17, 0.1, -0.12, -0.2, -1, -0.4] }), 'rear', [far1, y, 0.02], [0, -0.9, 0.5]);
}

/** The attack is shown first: the arm far back, the body wound up. */
export function coil(b: Pick<Blow, 'lead' | 'big' | 'kind'>): Pose {
  const k = b.big ? 1.25 : 1;
  if (b.lead) return like({ hip: [-0.1, 0.77 - 0.05 * (k - 1), 0.04], turn: 0.35, chest: -0.45 * k, lean: 0.12, tip: -0.12 * k, drop: 0.12, look: 0.15, nod: 0.14, lead: [-0.36 * k, b.kind === 'hook' ? 0.0 : 0.1, -0.36, -0.3, 0.5, -1], rear: [0.3, 0.1, 0.02, -0.1, -1, 0.5], front: [0.18, -0.1, 0.1, 0, 0.1], back: [-0.3, 0.15, 0.8, 0, 0.05] });
  return like({ hip: [-0.17 * k, 0.76 - 0.08 * (k - 1), 0.04], turn: 1.05, chest: 1.55 * (b.big ? 1.12 : 1), lean: -0.1 * k, tip: 0.1, drop: -0.16 * k, look: 0.1, nod: 0.16, rear: [-0.5 * k, b.big ? 0.16 : 0.08, 0.2, -0.5, 0.55, 0.8], lead: [0.44, 0.08, 0.02, 0, -1, -0.3], front: [0.3, -0.1, 0.25, b.big ? 0.05 : 0, 0], back: [-0.34, 0.14, 1.15, 0, 0] });
}

export const GUARD = like({ hip: [-0.05, 0.77, 0.02], chest: 0.62, turn: 0.6, lean: 0.2, look: 0.1, nod: 0.24, lead: [0.24, 0.17, -0.02, 0.1, -1, -0.12], rear: [0.23, 0.165, 0.115, 0.1, -1, 0.15], back: [-0.3, 0.14, 0.9, 0, 0.2] });
/** Ahead, under the punch. Back, away from it. */
export const DUCK = like({ hip: [0.03, 0.58, 0.05], lean: 0.62, tip: 0.2, chest: 0.7, look: 0.05, nod: -0.35, lead: [0.22, 0.1, -0.06, -0.3, -1, -0.3], rear: [0.2, 0.1, 0.1, -0.3, -1, 0.5], front: [0.27, -0.12, 0.35, 0, 0], back: [-0.32, 0.16, 0.95, 0, 0.6] });
export const SWAY = like({ hip: [-0.1, 0.74, 0.03], lean: -0.5, chest: 0.95, look: 0.1, nod: 0.3, lead: [0.3, 0.02, -0.05, -0.3, -1, -0.3], rear: [0.24, 0.07, 0.1, -0.3, -1, 0.5], back: [-0.36, 0.15, 1.05, 0, 0] });

/** Hit: `k` 0 to 1.3 how hard, `side` 1 when the fist came round from the camera side, -1 from the far side, 0 straight. */
export function hurt(k: number, side: number, low: boolean): Pose {
  if (low) return like({ hip: [-0.14 * k, 0.8 - 0.08 * k, 0], lean: 0.13 + 0.4 * k, chest: 0.7, nod: 0.12 + 0.3 * k, look: 0.1, lead: [0.24, -0.2, -0.04, -0.3, -1, -0.5], rear: [0.16, -0.24, 0.1, -0.3, -1, 0.6], back: [-0.27 - 0.16 * k, 0.14, 0.95, 0, 0] });
  return like({
    hip: [-0.1 * k, 0.83 - 0.05 * k, 0.02], lean: 0.08 - 0.5 * k, tip: -0.2 * side * k, chest: 0.85 - 0.75 * side * k, turn: 0.72 - 0.25 * side * k, look: 0.16 - 0.85 * side * k, nod: 0.1 - 0.75 * k,
    lead: [0.34 + 0.06 * k, 0.05 - 0.12 * k, -0.08 - 0.16 * k, -0.2, -1, -0.7], rear: [0.2 - 0.05 * k, 0.03 - 0.2 * k, 0.16 + 0.2 * k, -0.4, -0.8, 0.8],
    front: [0.23, -0.1, 0.35, 0.05 * k, -0.15 * k], back: [-0.27 - 0.18 * k, 0.15, 1, 0, 0.05],
  });
}

/** In the air: folded round the punch, arms and legs left behind. `t` in seconds keeps them moving. */
export function flying(t: number, fall: boolean): Pose {
  const w = Math.sin(t * 13), v = Math.cos(t * 11), a = fall ? 1 : 0.35;
  return like({
    hip: [0, 0.86, 0], lean: -0.16 + 0.1 * v * a, tip: 0.05, turn: 0.6, chest: 0.75 + 0.3 * w * a, look: 0.2, nod: -0.3 + 0.15 * v,
    lead: [0.42 - 0.2 * a * w, 0.16 + 0.28 * a * v, -0.2, 0.1, -0.5, -1], rear: [0.3 + 0.22 * a * w, 0.2 - 0.3 * a * v, 0.34, 0.1, -0.4, 1],
    front: [0.42 + 0.14 * a * w, -0.12, 0.2, 0.4 + 0.1 * a * v, 0.5], back: [0.12 - 0.2 * a * w, 0.14, 0.4, 0.24 - 0.08 * a * v, 0.8],
  });
}
/** Coming down on the feet again, arms up. */
export const DROP = like({ hip: [0, 0.88, 0], lean: 0.05, chest: 0.7, nod: 0.3, lead: [0.2, 0.3, -0.36, 0, -0.6, -1], rear: [0.02, 0.32, 0.4, 0, -0.6, 1], front: [0.14, -0.13, 0.2, 0.06, 0.6], back: [-0.12, 0.13, 0.5, 0.12, 0.8] });
/** Down on the platform: deep, one glove on the floor. */
export const LANDED = like({ hip: [-0.06, 0.42, 0.02], lean: 0.75, chest: 0.65, look: 0.05, nod: -0.25, lead: [0.12, -0.52, -0.12, -0.4, -0.2, -1], rear: [-0.3, 0.06, 0.38, -0.6, 0.5, 0.8], front: [0.26, -0.13, 0.35, 0, 0.1], back: [-0.24, 0.18, 0.9, 0, 0.95] });

export function won(t: number): Pose {
  const beat = Math.abs(Math.sin(t * 4.2)), hop = Math.max(0, beat - 0.45) * 0.16;
  return like({
    hip: [0, 0.86 + hop - 0.04 * (1 - beat), 0], turn: 1.15, chest: 1.3, lean: -0.08, look: 1.15, nod: -0.22, drop: -0.08,
    rear: [0.06, 0.52 + 0.05 * beat, 0.2, 0.3, 0, 1], lead: [0.16, -0.12 + 0.1 * beat, -0.12, -0.5, -0.8, -0.6],
    front: [0.15, -0.12, 0.7, hop * 0.9, 0.1 + 0.5 * (hop > 0.01 ? 1 : 0)], back: [-0.16, 0.12, 1.5, hop * 0.9, 0.1 + 0.5 * (hop > 0.01 ? 1 : 0)],
  });
}
export const lost = (t: number): Pose => like({ hip: [-0.05, 0.66 + 0.012 * Math.sin(t * 3), 0], lean: 0.72, chest: 0.75, nod: 0.55, look: 0.25, lead: [0.05, -0.36 + 0.01 * Math.sin(t * 3), -0.1, -0.5, 0.1, -1], rear: [-0.02, -0.36, 0.16, -0.5, 0.1, 1], front: [0.22, -0.13, 0.35, 0, 0], back: [-0.2, 0.16, 0.95, 0, 0.1] });

/** Standing ready: a light bounce, weight from one foot to the other. */
export function ready(t: number): Pose {
  const b = Math.sin(t * 7.4), s = Math.sin(t * 3.7);
  return like({
    hip: [-0.02 + 0.022 * s, 0.825 + 0.016 * b, 0.02], lean: 0.13 + 0.015 * s, chest: 0.85 + 0.05 * s,
    lead: [0.36 + 0.02 * s, 0.08 + 0.016 * Math.sin(t * 7.4 - 0.7), 0, -0.1, -1, -0.25], rear: [0.23, 0.07 + 0.014 * Math.sin(t * 7.4 - 1), 0.1, -0.15, -1, 0.45],
    front: [0.21, -0.1, 0.3, 0, 0.05 + 0.05 * b], back: [-0.27, 0.13, 0.95, 0, 0.3 + 0.08 * b],
  });
}
