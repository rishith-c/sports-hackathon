import * as THREE from 'three';
import { COLD } from '../stage';
import { J, type PoseFrame } from '../types';
import { LIGHTS, readAvatar, type Avatar } from './avatar';
import { Figure } from './figure';
import { finish, reflections, signal } from './finish';
import { canBeHuman, Edge, Lines, link, Morph, Pieces, tell, touched, type Stand } from './locker-look';
import { feel } from '../feel';
import { Contact } from './ground';
import { mood } from './gym';
import type { Cast, Shot, View } from './scene';

export type AvatarPart = keyof Avatar;
const DEG = Math.PI / 180, V = THREE.Vector3, Q = THREE.Quaternion;
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1);
const clamp = THREE.MathUtils.clamp, step = THREE.MathUtils.smoothstep;

// ---- The body: a few angles in, the same 33 joints as the camera gives out. It faces +x, its right hand is at +z.

// Lengths of the model at rest, so nothing is ever stretched.
const HIP = 0.895, HIPS = 0.092, TRUNK = 0.45, SHOULDERS = 0.166, UPPER = 0.2845, FORE = 0.2332, THIGH = 0.4499, SHIN = 0.382;
const ANKLE = 0.07, TOE = 0.174, HEEL = 0.042, STANCE = 0.132, PINKY = [17, 18];

const ONE = ['sway', 'drop', 'fwd', 'hipYaw', 'hipRoll', 'lean', 'side', 'twist', 'headYaw', 'headPitch', 'headRoll', 'own'] as const;
/** For each side: shoulder up and forward in metres, then the arm and the foot in degrees. `step` and `up` move the foot, in metres. */
const TWO = ['shrug', 'roll', 'swing', 'out', 'turn', 'bend', 'palm', 'wrist', 'heel', 'toe', 'step', 'up'] as const;
type Two = (typeof TWO)[number];
type Channel = (typeof ONE)[number] | `${Two}${'L' | 'R'}`;
const CHANNELS = [...ONE, ...TWO.flatMap((c) => [`${c}L`, `${c}R`])] as Channel[];
export type Body = Record<Channel, number>;

export const still = (): Body => {
  const b = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Body;
  return Object.assign(b, { drop: 0.012, outL: 13, outR: 13, swingL: -4, swingR: -4, turnL: 14, turnR: 14, bendL: 20, bendR: 20, palmL: -14, palmR: -14, wristL: 8, wristR: 8, toeL: 15, toeR: 15, stepL: 0.03, stepR: -0.03 });
};

const spin = (axis: THREE.Vector3, deg: number) => new Q().setFromAxisAngle(axis, deg * DEG);

export function bodyFrame(b: Body, t = 0): PoseFrame {
  const joints = new Array<number>(99).fill(0), put = (i: number, v: THREE.Vector3) => { v.toArray(joints, i * 3); };
  const sides = [{ s: -1, n: 'L' as const }, { s: 1, n: 'R' as const }];
  const feet = sides.map(({ s, n }) => {
    const heel = b[`heel${n}`], way = spin(Y, -s * b[`toe${n}`]), tilt = way.clone().multiply(spin(Z, -heel));
    // Up on the toes the foot turns about its tip, on the heel it turns about the heel.
    const pivot = heel >= 0 ? TOE : -HEEL, flat = new V(b[`step${n}`] - 0.045, ANKLE + b[`up${n}`], s * STANCE);
    const about = flat.clone().add(new V(pivot, -ANKLE, 0).applyQuaternion(way));
    return { ankle: about.add(new V(-pivot, ANKLE, 0).applyQuaternion(tilt)), way, tilt, s, n };
  });
  const pelvis = spin(Y, b.hipYaw).multiply(spin(X, b.hipRoll));
  const lifted = Math.min(...feet.map((f, i) => f.ankle.y - ANKLE - b[i ? 'upR' : 'upL']));
  const hips = new V(b.fwd, HIP - b.drop + lifted, b.sway), legs = feet.map((f) => new V(0, 0, f.s * HIPS).applyQuaternion(pelvis));
  // No higher than the legs can reach.
  feet.forEach((f, i) => { const far = Math.hypot(hips.x + legs[i].x - f.ankle.x, hips.z + legs[i].z - f.ankle.z), most = (THIGH + SHIN) * 0.9985; hips.y = Math.min(hips.y, f.ankle.y + Math.sqrt(Math.max(0.01, most * most - far * far)) - legs[i].y); });
  feet.forEach((f, i) => {
    const hip = legs[i].add(hips), down = f.ankle.clone().sub(hip), d = down.length(), dir = down.divideScalar(d);
    const along = (THIGH ** 2 - SHIN ** 2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2));
    const ahead = X.clone().applyQuaternion(f.way).lerp(X, 0.35); ahead.addScaledVector(dir, -ahead.dot(dir)).normalize();
    const l = f.n === 'L', sole = (x: number, y: number) => new V(x, y, 0).applyQuaternion(f.tilt).add(f.ankle);
    put(l ? J.leftHip : J.rightHip, hip); put(l ? J.leftKnee : J.rightKnee, hip.clone().addScaledVector(dir, along).addScaledVector(ahead, out)); put(l ? J.leftAnkle : J.rightAnkle, f.ankle);
    put(l ? J.leftHeel : J.rightHeel, sole(-HEEL, 0.022 - ANKLE)); put(l ? J.leftFoot : J.rightFoot, sole(TOE, 0.012 - ANKLE));
  });

  const chestTurn = spin(Y, b.twist).multiply(spin(Z, -b.lean)).multiply(spin(X, b.side));
  const chest = new V(0, TRUNK, 0).applyQuaternion(chestTurn).add(hips);
  for (const { s, n } of sides) {
    const l = n === 'L', get = (c: Two) => b[`${c}${n}`];
    const shoulder = new V(get('roll'), get('shrug'), s * SHOULDERS).applyQuaternion(chestTurn).add(chest);
    const arm = chestTurn.clone().multiply(spin(Z, get('swing'))).multiply(spin(X, -s * get('out'))).multiply(spin(Y, s * get('turn')));
    const elbow = new V(0, -UPPER, 0).applyQuaternion(arm).add(shoulder), fore = arm.clone().multiply(spin(Z, get('bend')));
    const wrist = new V(0, -FORE, 0).applyQuaternion(fore).add(elbow), hand = fore.clone().multiply(spin(Y, -s * get('palm'))).multiply(spin(X, s * get('wrist')));
    put(l ? J.leftShoulder : J.rightShoulder, shoulder); put(l ? J.leftElbow : J.rightElbow, elbow); put(l ? J.leftWrist : J.rightWrist, wrist);
    put(l ? J.leftIndex : J.rightIndex, new V(0.03, -0.1, 0).applyQuaternion(hand).add(wrist)); put(PINKY[l ? 0 : 1], new V(-0.036, -0.088, 0).applyQuaternion(hand).add(wrist));
  }
  // The neck takes a part of every turn of the head.
  const head = spin(Y, b.headYaw).multiply(spin(Z, -b.headPitch)).multiply(spin(X, b.headRoll));
  const neck = chestTurn.clone().multiply(spin(Z, -b.headPitch * 0.42)).multiply(spin(X, b.headRoll * 0.45));
  const ears = new V(0.03, 0.2268, 0).applyQuaternion(neck).add(chest);
  for (const { s, n } of sides) put(n === 'L' ? J.leftEar : J.rightEar, new V(0, 0, s * 0.075).applyQuaternion(head).add(ears));
  put(J.nose, new V(0.139, -0.033, 0).applyQuaternion(head).add(ears));
  return { t, joints, footHeight: Math.max(0, Math.min(b.upL, b.upR)) };
}

// ---- What it does. Every channel has its own keys, so the head leads and the arms follow. Values are added to how it stands.

type Keys = [t: number, v: number][];
interface Act { len: number; /** While the player keeps changing the same thing it stays here. */ hold: number; keys: Partial<Record<Channel, Keys>> }

/** Smooth through every key with no overshoot. */
function through(k: Keys, t: number) {
  const n = k.length - 1;
  if (t <= k[0][0]) return k[0][1];
  if (t >= k[n][0]) return k[n][1];
  let i = 0; while (k[i + 1][0] < t) i++;
  const slope = (a: number) => (k[a + 1][1] - k[a][1]) / (k[a + 1][0] - k[a][0]);
  const tan = (a: number) => { if (a === 0 || a === n) return 0; const p = slope(a - 1), q = slope(a); return p * q <= 0 ? 0 : (2 * p * q) / (p + q); };
  const h = k[i + 1][0] - k[i][0], u = (t - k[i][0]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * k[i][1] + (u3 - 2 * u2 + u) * h * tan(i) + (3 * u2 - 2 * u3) * k[i + 1][1] + (u3 - u2) * h * tan(i + 1);
}

/** The same keys for both sides, the right one a moment later. */
const both = (c: Two, keys: Keys, late = 0.07): Partial<Record<Channel, Keys>> => ({ [`${c}L`]: keys, [`${c}R`]: keys.map(([t, v]) => [t + late, v]) as Keys });
const up = (at: number, high = 25): Keys => [[at, 0], [at + 0.17, high], [at + 0.36, 0]];
const HOP = (at: number, times: number, high = 25): Keys => [[0, 0], ...Array.from({ length: times }, (_, i) => up(at + i * 0.38, high * (1 - i * 0.18))).flat().filter((k, i, a) => !i || k[0] - a[i - 1][0] > 0.03) as Keys];

/** How high the feet are in the jump, from 0.24 to 0.8 seconds. */
const LEAP: Keys = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [0.24 + i * 0.07, 0.26 * (i / 4) * (2 - i / 4)]);

export const ACTS = {
  /** Lifts both hands, looks at the palms, turns them over. */
  hands: { len: 3.1, hold: 1.25, keys: {
    own: [[0, 0], [0.25, 1], [2.3, 1], [2.9, 0]], headPitch: [[0, 0], [0.5, 34], [2.15, 31], [2.75, 0]], headYaw: [[0, 0], [0.45, 9], [0.95, 11], [1.45, -11], [2.0, -8], [2.6, 0]],
    lean: [[0, 0], [0.5, 4], [2.1, 3], [2.8, 0]], ...both('swing', [[0, 0], [0.62, 22], [2.05, 23], [2.75, -5], [3.05, 0]]), ...both('bend', [[0, 0], [0.62, 76], [1.4, 82], [2.05, 74], [2.7, -4], [3.05, 0]]),
    ...both('turn', [[0, 0], [0.62, 6], [2.05, 8], [2.7, 0]]), ...both('out', [[0, 0], [0.6, -3], [2.1, -2], [2.7, 3], [3.05, 0]]), ...both('palm', [[0, 0], [0.35, 10], [0.85, 112], [1.25, 108], [1.75, -62], [2.1, -58], [2.7, 0]], 0.12), ...both('wrist', [[0, 0], [0.8, -14], [1.4, 4], [2.1, -8], [2.7, 0]]),
  } },
  /** Lifts one hand, turns it over and looks at both sides. */
  hand: { len: 2.7, hold: 1, keys: {
    own: [[0, 0], [0.25, 1], [1.95, 1], [2.5, 0]], headPitch: [[0, 0], [0.45, 26], [1.85, 24], [2.4, 0]], headYaw: [[0, 0], [0.45, -17], [1.85, -15], [2.4, 0]], headRoll: [[0, 0], [0.8, -5], [1.4, 4], [2.2, 0]], lean: [[0, 0], [0.5, 2], [2.3, 0]],
    swingR: [[0, 0], [0.55, 30], [1.8, 31], [2.4, -5], [2.65, 0]], bendR: [[0, 0], [0.55, 88], [1.25, 94], [1.8, 86], [2.4, -4], [2.65, 0]], turnR: [[0, 0], [0.55, 10], [1.8, 12], [2.3, 0]], palmR: [[0, 0], [0.35, 10], [0.85, 116], [1.2, 112], [1.6, -58], [1.85, -54], [2.35, 0]], wristR: [[0, 0], [0.8, -14], [1.25, 5], [1.7, -8], [2.3, 0]], shrugR: [[0, 0], [0.5, 0.012], [1.9, 0.01], [2.4, 0]],
  } },
  /** For the last picture: takes a breath, pulls the shoulders back, lifts the chin and stays. */
  proud: { len: 1e6, hold: 0, keys: {
    own: [[0, 0], [0.5, 0.35]], ...both('shrug', [[0, 0], [0.45, 0.02], [0.9, -0.004]], 0.05), ...both('roll', [[0, 0], [0.4, 0.01], [0.95, -0.036]], 0.05), ...both('out', [[0, 0], [0.5, 4], [1.0, 9]], 0.05), ...both('swing', [[0, 0], [0.5, 3], [1.0, -6]], 0.05), ...both('bend', [[0, 0], [1, 6]], 0.05),
    lean: [[0, 0], [0.45, 2], [1.0, -5]], headPitch: [[0, 0], [0.4, 6], [1.0, -7]], drop: [[0, 0], [0.4, 0.014], [0.95, -0.006]],
  } },
  /** Rolls its shoulders back, then stands tall. */
  shoulders: { len: 2.5, hold: 1.1, keys: {
    own: [[0, 0], [0.2, 0.5], [1.7, 0.5], [2.3, 0]], ...both('shrug', [[0, 0], [0.3, 0.014], [0.55, 0.034], [0.85, 0.01], [1.1, -0.006], [1.8, 0]], 0.1), ...both('roll', [[0, 0], [0.26, 0.028], [0.6, 0], [0.88, -0.034], [1.4, -0.024], [2.1, 0]], 0.1),
    ...both('out', [[0, 0], [0.5, 7], [0.95, 13], [1.5, 9], [2.3, 0]], 0.1), ...both('swing', [[0, 0], [0.3, 9], [0.9, -13], [1.5, -8], [2.3, 0]], 0.1), ...both('bend', [[0, 0], [0.4, 14], [0.95, 20], [1.6, 10], [2.3, 0]], 0.1),
    lean: [[0, 0], [0.3, 4], [0.95, -6], [1.6, -4], [2.3, 0]], headPitch: [[0, 0], [0.35, 7], [0.95, -9], [1.6, -5], [2.2, 0]], headRoll: [[0, 0], [0.45, -7], [0.95, 5], [1.5, 0]], drop: [[0, 0], [0.35, 0.02], [0.9, -0.01], [1.8, 0]],
  } },
  /** Shows one side of the face, then the other, like in a mirror. */
  mirror: { len: 2.7, hold: 0.7, keys: {
    own: [[0, 0], [0.2, 0.75], [1.9, 0.75], [2.5, 0]], headYaw: [[0, 0], [0.42, 36], [0.85, 40], [1.4, -30], [1.8, -33], [2.4, 0]], headPitch: [[0, 0], [0.42, -9], [0.85, -10], [1.1, 3], [1.4, -7], [1.85, -7], [2.15, 7], [2.5, 0]], headRoll: [[0, 0], [0.45, 8], [0.9, 7], [1.45, -8], [1.9, -6], [2.4, 0]],
    twist: [[0, 0], [0.55, 8], [0.95, 9], [1.55, -7], [1.95, -6], [2.6, 0]], side: [[0, 0], [0.55, 2], [1.55, -2], [2.6, 0]],
  } },
  /** A hand up to the side of the head, then a nod. */
  touch: { len: 2.7, hold: 0.95, keys: {
    own: [[0, 0], [0.25, 0.6], [1.9, 0.5], [2.5, 0]], swingR: [[0, 0], [0.55, 82], [1.35, 80], [2.05, -6], [2.4, 0]], outR: [[0, 0], [0.55, 44], [1.35, 44], [2.0, 4], [2.4, 0]], turnR: [[0, 0], [0.5, -22], [1.35, -22], [2.0, 0]], bendR: [[0, 0], [0.5, 118], [1.35, 120], [2.05, -4], [2.4, 0]], palmR: [[0, 0], [0.5, 74], [1.35, 74], [2, 0]], wristR: [[0, 0], [0.55, -4], [0.76, 17], [0.98, 4], [1.18, 17], [1.4, 8], [2, 0]], shrugR: [[0, 0], [0.55, 0.03], [1.35, 0.03], [2, 0]],
    headRoll: [[0, 0], [0.5, 8], [1.35, 7], [1.9, 0]], headYaw: [[0, 0], [0.5, 10], [1.35, 8], [1.9, 0]], headPitch: [[0, 0], [0.5, 4], [1.3, 2], [1.7, 12], [2.05, -3], [2.4, 0]], side: [[0, 0], [0.55, -4], [1.35, -4], [2, 0]],
  } },
  /** One small jump, out of the old shoes and into the new ones, then a look at them. */
  shoes: { len: 3, hold: 0, keys: {
    ...both('up', LEAP, 0), drop: [[0, 0], [0.2, 0.13], [0.3, 0], ...LEAP.slice(1, -1).map(([t, v]) => [t, -v] as [number, number]), [0.8, 0], [0.92, 0.12], [1.2, 0.02], [1.6, 0]],
    lean: [[0, 0], [0.2, 15], [0.4, 0], [0.75, 3], [0.93, 14], [1.3, 7], [2.1, 5], [2.7, 0]], ...both('swing', [[0, 0], [0.2, -42], [0.45, 62], [0.75, 22], [0.95, -14], [1.35, -8], [2.2, -6], [2.8, 0]], 0.02), ...both('bend', [[0, 0], [0.2, 10], [0.45, 38], [0.8, 26], [1.0, 14], [1.6, 8], [2.8, 0]], 0.02), ...both('out', [[0, 0], [0.45, 10], [0.95, 18], [1.4, 9], [2.8, 0]], 0.02),
    own: [[0, 0], [0.15, 0.7], [2.1, 1], [2.8, 0]], headPitch: [[0, 0], [0.2, 10], [0.45, 14], [0.95, 26], [1.3, 40], [2.0, 38], [2.7, 0]], headYaw: [[0, 0], [1.2, 0], [1.5, -14], [1.95, 12], [2.6, 0]],
  } },
  /** Looks down at the number, then pulls the shoulders back to show it. */
  chest: { len: 2.6, hold: 0.75, keys: {
    own: [[0, 0], [0.18, 1], [0.9, 1], [1.5, 0.4], [2.3, 0]], headPitch: [[0, 0], [0.38, 30], [0.85, 28], [1.35, -9], [1.8, -7], [2.4, 0]], headRoll: [[0, 0], [0.4, 5], [0.85, 4], [1.3, 0]], lean: [[0, 0], [0.4, 3], [1.3, -7], [1.8, -6], [2.5, 0]],
    ...both('roll', [[0, 0], [0.4, 0.008], [1.25, -0.036], [1.8, -0.03], [2.5, 0]], 0.04), ...both('shrug', [[0, 0], [0.95, 0.016], [1.35, -0.004], [2.3, 0]], 0.04), ...both('out', [[0, 0], [0.4, 5], [1.3, 16], [1.8, 13], [2.5, 0]], 0.05), ...both('swing', [[0, 0], [0.4, 4], [1.3, -15], [1.8, -12], [2.5, 0]], 0.05), ...both('bend', [[0, 0], [0.4, 8], [1.3, 26], [1.8, 22], [2.5, 0]], 0.05),
  } },
  /** All new: arms open, looks itself over, then bounces on its toes. */
  whole: { len: 3.6, hold: 0.9, keys: {
    own: [[0, 0], [0.2, 0.9], [2.0, 0.9], [2.7, 0]], ...both('out', [[0, 0], [0.16, -3], [0.6, 15], [1.5, 13], [2.2, 4], [3.4, 0]], 0.05), ...both('turn', [[0, 0], [0.6, -46], [1.5, -42], [2.2, 0]], 0.05), ...both('swing', [[0, 0], [0.6, 8], [1.5, 9], [2.2, 0]], 0.05), ...both('bend', [[0, 0], [0.6, 34], [1.5, 30], [2.2, 22], [3.4, 0]], 0.05), ...both('palm', [[0, 0], [0.65, 84], [1.5, 80], [2.1, 0]], 0.05),
    headPitch: [[0, 0], [0.45, 26], [1.5, 26], [2.1, -4], [2.6, 0]], headYaw: [[0, 0], [0.55, 26], [0.95, 26], [1.4, -26], [1.7, -24], [2.2, 0]], twist: [[0, 0], [0.7, 7], [1.5, -7], [2.2, 0]], ...both('heel', HOP(2.1, 3), 0), drop: [[0, 0], [1.9, 0], [2.1, 0.03], [2.27, 0], [2.47, 0.022], [2.65, 0], [2.85, 0.018], [3.05, 0], [3.25, 0.012], [3.5, 0]],
  } },
  bounce: { len: 1.5, hold: 0.3, keys: { ...both('heel', HOP(0.12, 3, 22), 0), drop: [[0, 0], [0.12, 0.026], [0.29, 0], [0.49, 0.02], [0.67, 0], [0.87, 0.016], [1.05, 0], [1.25, 0.01], [1.5, 0]], ...both('bend', [[0, 0], [0.3, 22], [1.1, 18], [1.5, 0]]), ...both('swing', [[0, 0], [0.3, 7], [1.1, 5], [1.5, 0]]) } },
} satisfies Record<string, Act>;
export type ActName = keyof typeof ACTS;

const REACT: Record<AvatarPart, ActName> = { shell: 'hands', base: 'hands', accent: 'hand', light: 'mirror', visor: 'mirror', head: 'touch', build: 'shoulders', shoes: 'shoes', number: 'chest', body: 'whole', jersey: 'chest', skin: 'hands', hair: 'touch', hairColor: 'touch' };
/** What it does after a change from one look to the next, or null when nothing changed. */
export function reaction(from: Avatar, to: Avatar): ActName | null {
  const changed = (Object.keys(REACT) as AvatarPart[]).filter((k) => from[k] !== to[k]);
  // All of it at once: he jumps into it.
  return changed.length === 0 ? null : changed.length > 1 ? (changed.includes('body') || !changed.includes('shoes') || to.body !== 'machine' ? 'whole' : 'shoes') : REACT[changed[0]];
}

// ---- The round platform.

/** Turns like something heavy: a hand pulls it, it runs on when let go, and it can glide to an angle. */
export class Turntable {
  angle = 0; speed = 0;
  private goal: number | null = null; private pace = 3; held = false;
  hold() { this.held = true; this.goal = this.angle; }
  pull(by: number) { if (this.held) this.goal! += by; }
  letGo() { this.held = false; this.goal = null; this.speed = clamp(this.speed, -9, 9); }
  /** Glides the short way to an angle, or with `turns` goes round first. */
  to(angle: number, turns = 0, pace = 3) { if (this.held) return; const round = Math.PI * 2; this.goal = angle + Math.round((this.angle - angle) / round + turns) * round; this.pace = pace; }
  /** He is being turned, or still spins. The slow end of a turn does not count: he can be touched then. */
  get busy() { return this.held || Math.abs(this.speed) > 0.5; }
  step(dt: number) {
    const was = this.speed;
    if (this.goal !== null) { const w = this.held ? 13 : this.pace; this.speed += ((this.goal - this.angle) * w * w - 2 * w * this.speed) * dt; } else this.speed *= Math.exp(-dt * 1.5);
    this.angle += this.speed * dt;
    return dt ? (this.speed - was) / dt : 0;
  }
}

const TALL = 0.1, WIDE = 0.68, RING = 0.652;
/** Where the platform stands, and the side the camera looks from. */
export const SPOT = { x: 4.3, z: 0, yaw: 0.44 };
/** Where the camera goes for each part, above the platform, and how far the athlete turns away from it. */
export const FRAMING: Record<'all' | 'head' | 'feet' | 'chest', { y: number; tall: number; wide: number; rise: number; face: number }> = {
  all: { y: 0.73, tall: 2.34, wide: 1.3, rise: 0.06, face: 0.42 }, head: { y: 1.55, tall: 0.68, wide: 0.6, rise: 0.02, face: 0.5 },
  feet: { y: 0.15, tall: 0.8, wide: 0.85, rise: 0.22, face: 0.8 }, chest: { y: 1.27, tall: 0.98, wide: 0.8, rise: 0.04, face: 0.14 },
};
export const placeOf = (p: AvatarPart | null): keyof typeof FRAMING => (p === 'visor' || p === 'head' || p === 'light' || p === 'hair' || p === 'hairColor' ? 'head' : p === 'shoes' ? 'feet' : p === 'number' ? 'chest' : 'all');

/** Flat light: a fine line at a distance from the middle and the soft glow round it. The line is never thinner than a dot, so it never breaks up. */
const LINE = `uniform vec3 color; uniform float power; varying vec2 at;
  void main() { float r = length(at), d = abs(r - RING), w = max(.0021, fwidth(r)), core = exp(-d * d / (w * w)) * min(1., .0021 / w * 1.6);
    vec3 c = mix(color, vec3(1.), .55) * core * 2.7 + color * (FLAT); gl_FragColor = vec4(c * power, 1.); }`;

const WHITE = globalThis.document?.documentElement.dataset.look !== 'dark';
/** What he stands on: a low disc, white satin in the studio and dark in the gym. */
function platform() {
  const g = new THREE.Group(), glow = { color: { value: new THREE.Color('#fff') }, power: { value: 1 } }, made: { dispose(): void }[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y = 0) => { const o = new THREE.Mesh(geo, m); o.position.y = y; g.add(o); made.push(geo, m); return o; };
  // Satin top with fine lines cut in, like a dial, so a turn can be seen.
  const c = document.createElement('canvas'), n = c.width = c.height = 1024, x = c.getContext('2d')!;
  x.fillStyle = WHITE ? '#e9e9e8' : '#0d0e10'; x.fillRect(0, 0, n, n); x.translate(n / 2, n / 2);
  for (let i = 0; i < 120; i++) { const long = i % 10 === 0; x.save(); x.rotate((i / 120) * Math.PI * 2); x.fillStyle = WHITE ? (long ? '#26272a' : 'rgb(38 39 42 / .5)') : long ? '#cebfad' : 'rgb(206 191 173 / .42)'; x.fillRect(n * 0.425, long ? -2.6 : -1.5, n * (long ? 0.03 : 0.016), long ? 5.2 : 3); x.restore(); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; made.push(map);
  const top = add(new THREE.CircleGeometry(WIDE - 0.008, 160).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map, roughness: 0.62, metalness: 0, envMapIntensity: 0.5, specularIntensity: 0.16 }), TALL); top.receiveShadow = true;
  const steel = new THREE.MeshStandardMaterial(WHITE ? { color: '#f2f2f1', roughness: 0.5 } : { color: '#cebfad', roughness: 0.42, metalness: 1 }), dark = new THREE.MeshStandardMaterial(WHITE ? { color: '#d9d9d8', roughness: 0.55 } : { color: '#101114', roughness: 0.42, metalness: 0.5, envMapIntensity: 0.6 });
  const lathe = (p: [number, number][]) => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 200);
  add(lathe([[WIDE, TALL - 0.008], [WIDE - 0.001, TALL - 0.003], [WIDE - 0.004, TALL], [WIDE - 0.009, TALL + 0.0002]]), steel);
  const side = add(lathe([[WIDE - 0.045, 0.001], [WIDE - 0.045, 0.022], [WIDE - 0.004, 0.03], [WIDE, 0.036], [WIDE, TALL - 0.008]]), dark); side.castShadow = true;
  const light = (size: number, y: number, flat: string, ring: number) => {
    const o = add(new THREE.CircleGeometry(size, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: LINE.replace('FLAT', flat).replace('RING', ring.toFixed(4)) }), y);
    o.renderOrder = 2; return o;
  };
  // The ring let into the top, its shine on the dark top, and its light on the floor all round. On white there is no light to show.
  if (!WHITE) light(WIDE - 0.006, TALL + 0.0012, '.16 * exp(-d * 38.) + .05 * exp(-d * 7.)', RING);
  if (!WHITE) light(1.95, 0.0075, '(.2 * exp(-d * 15.) + .05 * exp(-d * 4.)) * step(WIDE1, r) * (1. - smoothstep(1.2, 1.95, r))'.replace('WIDE1', (WIDE - 0.046).toFixed(3)), WIDE - 0.03);
  return { group: g, glow, dispose: () => { for (const d of made) d.dispose(); } };
}

/** Takes light away behind the athlete, so the room falls back and the metal stands out. */
function shade() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 6.4).translate(0, 3.2, 0), new THREE.ShaderMaterial({ uniforms: { power: { value: 0.56 } }, transparent: true, depthWrite: false, vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float power; varying vec2 at; void main() { gl_FragColor = vec4(.004, .0045, .006, power * smoothstep(0., 1.2, at.y) * (1. - smoothstep(4., 7., abs(at.x)))); }' }));
  m.renderOrder = 1; return m;
}

/** A ring of light that rises round the athlete: a bright edge, and a faint curtain hanging from it. White light does not show on white paper, so there it has a soft shadow round it. */
const ROUND = 0.5, CURTAIN = 0.34;
/** Seconds for one body to turn into the other. */
const TURN = 1.2;
function halo() {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(ROUND, ROUND, CURTAIN + 0.08, 160, 1, true).translate(0, (0.12 - CURTAIN) / 2, 0), new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color('#fff') }, power: { value: 0 }, paper: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying float y; varying float side; void main() { y = position.y; vec4 at = modelViewMatrix * vec4(position, 1.); side = abs(dot(normalize(normalMatrix * vec3(position.x, 0., position.z)), normalize(at.xyz))); gl_Position = projectionMatrix * at; }',
    fragmentShader: 'uniform vec3 color; uniform float power, paper; varying float y; varying float side; void main() { float w = max(.0026, fwidth(y) * 1.1), d = abs(y); vec3 c = mix(color, vec3(1.), .6) * exp(-d * d / (w * w)) * 5. + color * (exp(-d * 70.) * .5 + (y < 0. ? .1 * smoothstep(0., .8, side) * exp(y * 11.) : 0.)); gl_FragColor = vec4(c * power, paper * power * .5 * exp(-d * 48.)); }',
  }));
  m.renderOrder = 3; m.frustumCulled = false; return m;
}

/** A value that follows another one with weight and no overshoot. */
class Glide { v = 0; constructor(public x: number) {} to(goal: number, w: number, dt: number) { const k = Math.exp(-w * dt), d = this.x - goal, m = (this.v + w * d) * dt; this.v = (this.v - w * m) * k; this.x = goal + (d + m) * k; return this.x; } }

/** The player's athlete on show: a slow camera, a platform to turn by hand, and an athlete that is never quite still. */
export class Locker implements View {
  readonly mood = 'locker';
  private avatar: Avatar | null = null;
  private part: AvatarPart | null = null;
  private table = new Turntable();
  private stand: ReturnType<typeof platform> | null = null;
  private contact: Contact | null = null;
  private dim: ReturnType<typeof shade> | null = null;
  /** 1 in a bright studio, 0 in the dark gym. */
  private paper = 0;
  private off: (() => void)[] = [];
  private lines: Lines | null = null;
  /** The body on show, and the moment one body turns into the other: seconds since the line left the platform. */
  private human = false; private turn: number | null = null; private man: Cast['hero']['human'] | null = null;
  /** When this view was last left. The finer athlete comes in with a leave and an enter at once, and nothing may jump then. */
  private left0 = -Infinity;
  /** The choosing is over: he faces the camera in a brighter light. */
  private final = false; private cast: Cast | null = null;
  /** The edge light: what the pointer is over, on the body or in the panel, and a short flash for a part just opened. */
  private edge: Edge | null = null; private point: { x: number; y: number } | null = null; private over: AvatarPart | null = null; private asked: AvatarPart | null = null; private flash = 0;
  private pieces: Pieces | null = null; private morph: Morph | null = null; private kick = { x: 0, v: 0 };
  private halos: ReturnType<typeof halo>[] = []; private lit = 0;
  private time = 0;
  private act: { name: ActName; t: number } | null = null;
  /** What is left of the last movement when a new one starts, so nothing ever snaps. */
  private left = new Map<Channel, { x: number; v: number }>();
  private now: Body = still(); private speed: Partial<Body> = {};
  private weight = new Glide(0); private weightTo = 1; private weightAt = 3; private restAt = 9;
  private look = { yaw: new Glide(0), pitch: new Glide(0) };
  private sag = { x: 0, v: 0 }; private lag = { x: 0, v: 0 };
  private cam = { y: new Glide(1), tall: new Glide(3), wide: new Glide(1.5), rise: new Glide(0.2), yaw: new Glide(SPOT.yaw - 0.5) };
  private zoom = 1; private reach = 0; private tip = 0; private pulse = 0; private blinkAt = 2;

  /** The part being changed. The camera glides there. */
  focus(part: AvatarPart | null) {
    if (part === this.part) return;
    const moved = placeOf(part) !== placeOf(this.part); this.part = part; this.flash = part ? 0.75 : 0;
    if (moved) { this.zoom = 1; this.reach = 0; this.tip = 0; this.table.to(this.home(), 0, 3.4); }
  }
  /** The look that is on now. When it changed, the athlete reacts. */
  wear(a: Avatar) {
    const was = this.avatar, act = was && reaction(was, a);
    this.avatar = { ...a };
    if (was && was.body === a.body && !this.human) this.pieces?.change(was, a);
    if (!act) return;
    this.pulse = 1; this.sag.v += 0.16;
    // Another body: he stands still for the line, and looks at his new hands after it.
    if (was.body !== a.body) { this.pieces?.stop(a); this.focus(null); this.table.to(this.home(), 0, 2.3); this.zoom = 1; this.reach = 0; this.restAt = this.time + 12; this.act = null; return; }
    if ((Object.keys(a) as AvatarPart[]).filter((k) => a[k] !== was[k]).length > 1) { this.focus(null); this.table.to(this.home(), 1, 2.3); }
    this.play(act);
  }
  play(name: ActName) {
    this.restAt = this.time + ACTS[name].len + 6;
    const was = this.act, from = this.acting();
    // The same thing again: it keeps looking instead of starting over.
    if (was?.name === name) { if (was.t < ACTS[name].hold) return; was.t = ACTS[name].hold; } else this.act = { name, t: 0 };
    const to = this.acting();
    for (const c of CHANNELS) { const d = from[c] - to[c], old = this.left.get(c); if (Math.abs(d) > 1e-4 || old) this.left.set(c, { x: d + (old?.x ?? 0), v: (this.speed[c] ?? 0) }); }
  }

  /** He turns to the camera, a ring of light goes up once and the gym gets brighter. */
  private finish(on: boolean) {
    this.final = on; this.zoom = 1; this.reach = 0; this.tip = 0; this.part = null; mood(on ? 'win' : 'locker', 1.4);
    this.table.to(this.home(), 0, 2.6); if (on) { this.play('proud'); this.rise = 0; this.restAt = Infinity; } else { this.play('bounce'); this.rise = null; }
  }
  private rise: number | null = null;
  /** One still picture of him, upright, for a file on this Mac. */
  private async picture(): Promise<Blob | null> {
    const c = this.cast; if (!c) return null;
    // Capture at the current drawing size. A full 2x multisampled post-processing
    // buffer per click used to thrash the GPU and could lose the WebGL context.
    const { renderer: r, composer: k } = c;
    if (r.getContext().isContextLost()) return null;
    const from = r.domElement, h = from.height, w = Math.min(from.width, Math.round(h * 0.8));
    if (!w || !h) return null;
    const to = document.createElement('canvas'), g = to.getContext('2d');
    if (!g) return null;
    const mid = (tip.set(SPOT.x, 1, SPOT.z).project(c.camera).x * 0.5 + 0.5) * from.width;
    const hide = [this.edge!.group, ...this.halos], before = hide.map(m => m.visible);
    try {
      for (const m of hide) m.visible = false;
      k.render();
      to.width = w; to.height = h;
      g.drawImage(from, clamp(mid - w / 2, 0, from.width - w), 0, w, h, 0, 0, w, h);
    } finally {
      hide.forEach((m, i) => { m.visible = before[i]; });
    }
    // Dark words on a bright floor, light words on a dark one.
    const under = g.getImageData(Math.round(w * 0.05), Math.round(h * 0.93), Math.max(1, Math.round(w * 0.12)), Math.max(1, Math.round(h * 0.03))).data; let sum = 0; for (let i = 0; i < under.length; i += 4) sum += under[i] + under[i + 1] + under[i + 2];
    g.fillStyle = sum / (under.length / 4) / 3 > 128 ? '#17181a' : '#f4f1ec'; g.font = `650 ${Math.round(h * 0.024)}px -apple-system, "SF Pro Display", sans-serif`; g.fillText('Somatic', w * 0.055, h * 0.955);
    return new Promise((done) => to.toBlob(done, 'image/png'));
  }

  /** The angle that shows the current part best. */
  private home() { return SPOT.yaw - Math.PI / 2 - (this.final ? 0.06 : FRAMING[placeOf(this.part)].face); }
  private acting(): Body {
    const b = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Body;
    if (this.act) for (const [c, k] of Object.entries(ACTS[this.act.name].keys)) b[c as Channel] = through(k as Keys, this.act.t);
    return b;
  }

  enter(c: Cast) {
    this.stand = platform(); this.contact = new Contact(); this.contact.mesh.position.set(SPOT.x, TALL + 0.0006, SPOT.z); this.contact.mesh.scale.set(0.115, 1, 0.184);
    this.stand.group.position.set(SPOT.x, 0, SPOT.z); this.dim = shade(); const wall = c.scene.background; this.paper = wall instanceof THREE.Color && wall.g > 0.4 ? 1 : 0;
    c.scene.add(this.stand.group, this.contact.mesh, this.dim);
    // The human can be chosen once he is loaded, and never before.
    const man = this.man = c.hero.human, loaded = () => { if (this.man === man) canBeHuman(man.touch.size > 0); };
    canBeHuman(man.touch.size > 0);
    man.prepare(this.avatar ?? readAvatar({})).then(loaded, () => {
      if (this.man === man) canBeHuman(false, true);
    });
    this.human = man.on; this.turn = null;
    this.pieces = new Pieces(c.hero.group); this.morph = new Morph(c.hero.group);
    const done = (e: Event) => this.finish((e as CustomEvent<boolean>).detail); link.addEventListener('finish', done); link.picture = () => this.picture(); this.off.push(() => { link.removeEventListener('finish', done); link.picture = null; });
    this.edge = new Edge(c.hero.group); c.scene.add(this.edge.group);
    this.halos = [halo(), halo(), halo()]; for (const h of this.halos) { h.visible = false; c.scene.add(h); }
    // The line is where the front of the ring is, as the camera sees it.
    this.lines = new Lines(c.hero.group, c.renderer, c.composer, (y) => tip.set(SPOT.x + Math.sin(this.cam.yaw.x) * ROUND, y, SPOT.z + Math.cos(this.cam.yaw.x) * ROUND).project(c.camera).y * 0.5 + 0.5);
    if (performance.now() - this.left0 > 60) {
      this.table = new Turntable(); this.table.angle = this.home() - 0.9; this.table.to(this.home(), 0, 1.7);
      this.act = null; this.left.clear(); this.time = 0; this.restAt = 9; this.weightAt = 3;
    }
    const h = c.host, on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { h.addEventListener(k, f, o); this.off.push(() => h.removeEventListener(k, f, o)); };
    let drag: { id: number; x: number; y: number; far: number; part: AvatarPart | null } | null = null; // `part` is what was under the pointer when it went down
    // The pointer over the body lights a part, and a click without a drag opens it.
    const see = (e: PointerEvent) => { const b = h.getBoundingClientRect(); this.point = e.pointerType !== 'touch' && !(e.target as Element).closest('button, input, label, a') ? { x: ((e.clientX - b.left) / b.width) * 2 - 1, y: 1 - ((e.clientY - b.top) / b.height) * 2 } : null; };
    on('pointermove', see); on('pointerleave', () => { this.point = null; });
    const asked = (e: Event) => { this.asked = (e as CustomEvent<AvatarPart | null>).detail; }; link.addEventListener('over', asked); this.off.push(() => link.removeEventListener('over', asked));
    const css = { cursor: h.style.cursor, touch: h.style.touchAction }; h.style.cursor = 'grab'; h.style.touchAction = 'none';
    on('pointerdown', (e) => { if (e.button || (e.target as Element).closest('button, input, label, a')) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, part: this.over }; h.setPointerCapture(e.pointerId); h.style.cursor = 'grabbing'; this.table.hold(); });
    on('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; this.table.pull(((e.clientX - drag.x) / Math.max(400, h.clientHeight)) * 5.4); this.tip = clamp(this.tip + ((e.clientY - drag.y) / h.clientHeight) * 1.1, -0.12, 0.5); drag.far += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; });
    const end = (e: PointerEvent) => { if (drag?.id !== e.pointerId) return; const part = e.type === 'pointerup' && drag.far < 6 && drag.part; drag = null; h.style.cursor = 'grab'; this.table.letGo(); if (part) tell('touch', part); };
    on('pointerup', end); on('pointercancel', end);
    on('wheel', (e) => {
      e.preventDefault();
      const f = FRAMING[placeOf(this.part)], was = this.zoom;
      this.zoom = clamp(was * Math.exp(clamp(e.deltaY * (e.deltaMode ? 16 : 1), -80, 80) * 0.0022), 0.46 / f.tall, Math.max(1.15, 2.6 / f.tall));
      // Comes closer to what is under the pointer.
      this.reach += (0.5 - (e.clientY - h.getBoundingClientRect().top) / h.clientHeight) * f.tall * (was - this.zoom);
      const room = Math.max(0, 1 - this.zoom) * f.tall * 0.5; this.reach = clamp(this.reach, -room, room);
    }, { passive: false });
    this.off.push(() => { h.style.cursor = css.cursor; h.style.touchAction = css.touch; });
  }
  leave(c: Cast) {
    this.left0 = performance.now(); this.cast = null; this.man = null; this.final = false; this.rise = null;
    for (const f of this.off.splice(0)) f();
    if (this.stand) { c.scene.remove(this.stand.group); this.stand.dispose(); } if (this.contact) { c.scene.remove(this.contact.mesh); this.contact.mesh.geometry.dispose(); (this.contact.mesh.material as THREE.Material).dispose(); }
    if (this.dim) { c.scene.remove(this.dim); c.lamp.intensity = 0; this.dim.geometry.dispose(); this.dim.material.dispose(); }
    if (this.turn !== null) c.hero.change(null); this.turn = null;
    this.morph?.stop(); if (this.avatar) this.pieces?.stop(this.avatar); this.pieces = this.morph = null;
    if (this.edge) { c.scene.remove(this.edge.group); this.edge.dispose(); } this.edge = null; this.point = this.over = this.asked = null;
    this.lines?.dispose(); this.lines = null; for (const h of this.halos.splice(0)) { c.scene.remove(h); h.geometry.dispose(); h.material.dispose(); }
    this.stand = this.contact = this.dim = null; signal.talk.value = 0;
  }

  frame(dt: number, c: Cast): Shot {
    this.time += dt; this.cast = c;
    const push = this.table.step(dt), t = this.time, f = FRAMING[placeOf(this.part)], cam = this.cam;
    // A slow drift, calmer when it is close.
    const near = clamp(f.tall * this.zoom / 2.3, 0.25, 1), w = 4.6;
    cam.yaw.to(SPOT.yaw + Math.sin(t * 0.23) * 0.15 * near - (this.turn === null ? 0 : 0.75), 1.9, dt); cam.rise.to(f.rise + this.tip + Math.sin(t * 0.17 + 1) * 0.02 * near, w, dt);
    cam.tall.to(f.tall * this.zoom * (1 + 0.012 * Math.sin(t * 0.31)), w, dt); cam.wide.to(f.wide * this.zoom, w, dt); cam.y.to(TALL + f.y + this.reach, w, dt);

    // One body turns into the other: the line cuts both at its height, and the camera moves round him meanwhile.
    if (c.hero.human.on) canBeHuman(true); // He already stands there, so the panel need not wait for the rest of his loading.
    if (c.hero.human.on !== this.human) { this.human = c.hero.human.on; this.turn = 0; }
    let ring: number | null = null;
    if (this.turn !== null) {
      this.turn += dt; const u = Math.min(1, this.turn / TURN);
      if (u < 1) c.hero.change((ring = TALL - 0.03 + 1.96 * (0.5 * u + 0.5 * u * u * (3 - 2 * u)))); else { c.hero.change(null); this.turn = null; this.lines!.skip(); this.play('hands'); }
    }

    const b = this.body(dt, push), frame = bodyFrame(b, t * 1000), g = c.hero.group;
    g.position.set(SPOT.x, TALL, SPOT.z); g.rotation.set(0, this.table.angle, 0); c.pose(frame);
    this.morph!.step(dt);
    for (const k of this.pieces!.step(dt, standOf(frame))) { // It is on: a click, and the body takes the knock.
      feel.tap(); this.pulse = 1; if (k === 'shoes') this.sag.v += 0.2; else { this.kick.v += k === 'head' ? 95 : -80; this.sag.v += 0.05; }
    }
    const s = this.stand!; s.group.rotation.y = this.table.angle; this.contact!.clear(); this.contact!.add(frame, g);
    this.pulse *= Math.exp(-dt * 2.4); s.glow.power.value = 0.8 + 0.9 * this.pulse + 0.05 * Math.sin(t * 1.5);
    s.glow.color.value.lerp(tint.set(LIGHTS[this.avatar && !this.human ? this.avatar.light : 'white'].color), 1 - Math.exp(-dt * 9));
    // The line on the visor blinks now and then.
    if (t > this.blinkAt + 0.16) this.blinkAt = t + 2.4 + Math.random() * 4;
    signal.talk.value = t > this.blinkAt ? -1.35 * Math.sin(((t - this.blinkAt) / 0.16) * Math.PI) : 0.5 * this.pulse;
    const sx = Math.sin(cam.yaw.x), cz = Math.cos(cam.yaw.x);
    this.dim!.position.set(SPOT.x - sx * 1.5, 0, SPOT.z - cz * 1.5); this.dim!.rotation.y = cam.yaw.x;
    // The part under the pointer lights up along its edge.
    const free = this.turn === null && !this.final && !this.table.busy && !runs0(this.lines!);
    this.over = this.point && free ? touched(sight(this.point, c), frame, this.human) : null;
    if (!this.table.held) c.host.style.cursor = this.over ? 'pointer' : 'grab';
    this.flash = Math.max(0, this.flash - dt); const lit = this.over ?? this.asked ?? (this.flash > 0 ? this.part : null);
    this.edge!.show(lit, (this.over || this.asked ? 1 : 0.8) * (this.paper ? 0.2 : 1)); this.edge!.step(dt, s.glow.color.value, this.human);

    // A new look runs up the body behind a ring of light that leaves the platform. Close up it only crosses what can be seen.
    const half = cam.tall.x * 0.56, low = Math.max(TALL - 0.02, cam.y.x - half), high = Math.min(TALL + 1.92, cam.y.x + half);
    if (ring !== null || dt > 0.03 || this.table.held) this.lines!.skip();
    else this.lines!.step(dt, low, Math.max(high, low + 0.3));
    if (this.rise !== null && (this.rise += dt / 1.5) >= 1) this.rise = null;
    const runs = ring !== null ? [{ y: ring, u: this.turn! / TURN }] : this.rise !== null ? [{ y: TALL + 2.1 * step(this.rise, 0, 1), u: this.rise }] : this.lines!.lines;
    this.halos.forEach((h, i) => { const l = runs[i]; h.visible = !!l; if (!l) return; h.position.set(SPOT.x, l.y, SPOT.z); h.material.uniforms.color.value.copy(s.glow.color.value); h.material.uniforms.paper.value = this.paper; h.material.uniforms.power.value = Math.min(1, l.u * 9, (1 - l.u) * 7); });
    this.lit += ((runs.length ? 1 : 0) - this.lit) * (1 - Math.exp(-dt * 14)); this.dim!.material.uniforms.power.value = this.paper ? 0.07 + 0.3 * this.lit : 0.56; s.glow.power.value *= 1 - 0.55 * this.lit;
    c.lamp.color.copy(s.glow.color.value); c.lamp.intensity = 0.22 * s.glow.power.value + 0.9 * this.lit;
    c.lamp.position.set(SPOT.x + sx * 0.74, THREE.MathUtils.lerp(TALL + 0.1, runs[0]?.y ?? TALL + 0.1, this.lit), SPOT.z + cz * 0.74);
    return { at: new V(SPOT.x, cam.y.x, SPOT.z), yaw: cam.yaw.x, rise: cam.rise.x, tall: cam.tall.x, wide: cam.wide.x };
  }

  private body(dt: number, push: number): Body {
    const t = this.time, b = still(), wave = (every: number, at = 0) => Math.sin((t / every) * Math.PI * 2 + at);
    // Now and then the weight moves to the other leg.
    if (t > this.weightAt) { this.weightTo = this.weightTo > 0 ? -0.8 - Math.random() * 0.2 : 0.8 + Math.random() * 0.2; this.weightAt = t + 5 + Math.random() * 5; }
    const w = this.weight.to(this.weightTo, 2.2, dt), breath = wave(4.1);
    b.sway += 0.03 * w; b.hipRoll -= 4 * w; b.side += 2.6 * w; b.twist -= 3 * w; b.headRoll -= 1.6 * w; b.hipYaw += 3 * w; b.drop += 0.004;
    b.shrugL += 0.0045 * breath; b.shrugR += 0.0045 * breath; b.lean += 1.5 - 0.8 * breath; b.outL += 0.9 * breath; b.outR += 0.9 * breath;
    b.swingL += 1.6 * wave(5.3) + 2 * w; b.swingR += 1.6 * wave(6.1, 1) - 2 * w; b.bendL += 2 * wave(4.7, 2); b.bendR += 2 * wave(5.9, 3);
    b.headYaw += 2.2 * wave(7.7) + 1.2 * wave(3.1, 1); b.headPitch += 1 * wave(6.3, 2) + 2;

    // Left alone for a while, it loosens up by itself.
    if (this.act) { this.act.t += dt; if (this.act.t > ACTS[this.act.name].len) this.act = null; }
    else if (t > this.restAt) this.play((['shoulders', 'bounce', 'shoulders', 'hands'] as const)[Math.floor(Math.random() * 4)]);
    const a = this.acting();
    for (const [c, s] of this.left) { // a leftover dies out by itself, smoothly
      const k = 9, e = Math.exp(-k * dt), m = (s.v + k * s.x) * dt; s.v = (s.v - k * m) * e; s.x = (s.x + m) * e; a[c] += s.x;
      if (Math.abs(s.x) + Math.abs(s.v) < 1e-4) this.left.delete(c);
    }
    for (const c of CHANNELS) { this.speed[c] = dt ? (a[c] - this.now[c]) / dt : 0; this.now[c] = a[c]; b[c] += a[c]; }

    // Its eyes stay with the player while it is turned, as far as a neck goes.
    let seen = this.cam.yaw.x - Math.PI / 2 - this.table.angle; seen = Math.atan2(Math.sin(seen), Math.cos(seen));
    const sees = 1 - step(Math.abs(seen), 1.35, 2.1), free = 1 - clamp(a.own, 0, 1);
    const yaw = this.look.yaw.to((clamp(seen, -1.05, 1.05) * sees * 0.86) / DEG, 5, dt) * free, pitch = this.look.pitch.to(-this.cam.rise.x * 0.7 * sees / DEG, 5, dt) * free;
    const n = this.kick; n.v += (-260 * n.x - 20 * n.v) * dt; n.x += n.v * dt; b.headPitch += n.x;
    b.headYaw += yaw; b.twist += yaw * 0.14; b.headPitch += pitch;

    // The chest and the arms trail behind when the platform is pushed, and swing out when it is fast.
    const l = this.lag; l.v += (-95 * l.x - 11 * l.v - clamp(push, -30, 30) * 46) * dt; l.x = clamp(l.x + l.v * dt, -20, 20);
    const s = this.sag; s.v += (-150 * s.x - 15 * s.v) * dt; s.x += s.v * dt; b.drop += s.x;
    const fast = Math.min(16, this.table.speed ** 2 * 1.6); b.twist += l.x * 0.55; b.headYaw += l.x * 0.35; b.swingL += l.x * 0.8; b.swingR -= l.x * 0.8; b.outL += fast; b.outR += fast; b.drop += fast * 0.0012;
    return b;
  }
}
const eye = new THREE.Raycaster(), spot = new THREE.Vector2();
/** The line of sight through a point of the picture, in the athlete's own space. */
const sight = (p: { x: number; y: number }, c: Cast) => { eye.setFromCamera(spot.set(p.x, p.y), c.camera); return eye.ray.clone().applyMatrix4(c.hero.group.matrixWorld.clone().invert()); };
const runs0 = (l: Lines) => l.lines.length > 0;
/** Where the head is, where it looks, and how high the feet are. */
function standOf(f: PoseFrame): Stand {
  const at = (i: number) => new V(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]), head = at(J.leftEar).add(at(J.rightEar)).multiplyScalar(0.5), ahead = at(J.nose).sub(head); ahead.y = 0;
  return { head, ahead: ahead.normalize(), up: f.footHeight };
}
const tint = new THREE.Color(), tip = new THREE.Vector3();

// ---- Little pictures of the real pieces, for the panel.

/** How each kind of piece is looked at: what is in the middle, how much is seen in metres, and from how far round and above. */
const LOOK = {
  visor: { at: [0.03, 1.568, 0], tall: 0.33, round: 0.5, above: 0.02 }, head: { at: [0.03, 1.57, 0], tall: 0.4, round: 0.7, above: 0.08 },
  build: { at: [0, 1.16, 0], tall: 0.72, round: 0.32, above: 0 }, shoes: { at: [-0.02, 0.04, 0.138], tall: 0.3, round: 1.05, above: 0.24 },
  // A ball of the material itself.
  shell: { at: [0, 0, 0], tall: 2.04, round: 0.5, above: 0.12 }, base: { at: [0, 0, 0], tall: 2.04, round: 0.5, above: 0.12 }, accent: { at: [0, 0, 0], tall: 2.04, round: 0.5, above: 0.12 },
} as const;
const STUFF = { shell: 'shell', base: 'black', accent: 'accent' } as const;
export type Pictured = keyof typeof LOOK;
let album: Promise<Album> | null = null;
type Holder = { geometry: THREE.BufferGeometry };

/** A second, small athlete in a room of its own. It puts a piece on, has its picture taken, and takes it off again. */
export class Album {
  static open() { return (album ??= Figure.load().then(async (f) => { const a = new Album(f); await a.warm(); return a; })); }
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(16, 1, 0.05, 20);
  private shoe: boolean | null = null; private ball: THREE.Mesh; private pieces: { on: Holder; geometry: THREE.BufferGeometry }[]; private cut = new Map<string, Map<THREE.BufferGeometry, THREE.BufferGeometry>>();
  private stuff: Partial<Record<keyof typeof STUFF, THREE.Material>> = {};

  private constructor(private figure: Figure) {
    const r = this.renderer; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.2;
    const lamp = (color: string, power: number, x: number, y: number, z: number) => { const l = new THREE.DirectionalLight(color, power); l.position.set(x, y, z); this.scene.add(l); };
    lamp('#fff1de', 2.2, 2, 3, 2.4); lamp('#ffd2a1', 3.4, -2.6, 1.6, -2); lamp('#dfe6ff', 0.8, 2.4, 0.4, -1.4);
    this.scene.environment = reflections(r); this.scene.add(figure.group);
    // All athletes share one list of parts, so this one gets a list of its own.
    const own = figure as unknown as { parts?: Holder[] }; own.parts &&= own.parts.map((p) => ({ ...p }));
    this.pieces = [...(figure.group.children as THREE.SkinnedMesh[]), ...(own.parts ?? [])].map((on) => ({ on, geometry: on.geometry }));
    const round = new THREE.SphereGeometry(1, 96, 64); round.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(round.attributes.position.count).fill(1), 1));
    this.ball = new THREE.Mesh(round); this.ball.visible = false; this.scene.add(this.ball);
    this.stand(false);
  }

  /** Arms a little away from the body. For shoes the left leg goes out of the picture, so one shoe fills it. */
  private stand(shoe: boolean) {
    if (this.shoe === shoe) return; this.shoe = shoe;
    const b = still(); b.outL = b.outR = 16; const f = bodyFrame(b), p = f.joints;
    if (shoe) for (const [j, back] of [[J.leftKnee, 0.42], [J.leftAnkle, 0.84], [J.leftHeel, 0.86], [J.leftFoot, 0.84]]) { p[j * 3] = p[J.leftHip * 3] - back; p[j * 3 + 1] = p[J.leftHip * 3 + 1] - (j === J.leftFoot ? 0.2 : 0); p[j * 3 + 2] = p[J.leftHip * 3 + 2]; }
    this.figure.pose(f, COLD);
  }

  /** Gets everything ready bit by bit, so the big picture never stops for it. */
  private async warm() {
    const on = this.renderer.domElement; on.width = on.height = 8; this.ball.visible = true;
    for (const kind of Object.keys(STUFF) as (keyof typeof STUFF)[]) { this.ball.material = this.stuff[kind] = finish(STUFF[kind]); await this.renderer.compileAsync(this.scene, this.camera); }
  }

  /** Dresses the small athlete. A build is cut into the model itself, so each build has its own copy, cut once. */
  private wear(a: Avatar) {
    a = { ...a, body: 'machine' };
    let set = this.cut.get(a.build); if (!set) this.cut.set(a.build, (set = new Map()));
    for (const { on, geometry: g } of this.pieces) { let c = set.get(g); if (!c) { c = g.clone(); c.userData = { ...g.userData }; set.set(g, c); } on.geometry = c; }
    this.figure.wear(a);
  }

  /** Draws the piece on a canvas, on this look, then goes back to the look itself. */
  take(kind: Pictured, choice: string, now: Avatar, on: HTMLCanvasElement) {
    const { at, tall, round, above } = LOOK[kind], r = this.renderer, c = this.camera, g = on.getContext('2d')!;
    r.toneMappingExposure = kind === 'accent' ? 0.62 : 1.2; r.setSize(on.width, on.height, false); c.aspect = on.width / on.height; c.updateProjectionMatrix();
    const d = tall / 2 / Math.tan(8 * DEG), to = new V(...at);
    c.position.set(Math.cos(round) * Math.cos(above), Math.sin(above), Math.sin(round) * Math.cos(above)).multiplyScalar(d).add(to); c.lookAt(to);
    this.stand(kind === 'shoes'); const stuff = kind in STUFF; this.figure.group.visible = !stuff; this.ball.visible = stuff;
    if (stuff) this.ball.material = this.stuff[kind as keyof typeof STUFF]!;
    try {
      this.wear({ ...now, ...(kind === 'visor' && { head: 'none' }), [kind]: choice }); r.render(this.scene, c);
      g.clearRect(0, 0, on.width, on.height); g.drawImage(r.domElement, 0, 0);
    } finally { this.wear(now); }
  }
}
