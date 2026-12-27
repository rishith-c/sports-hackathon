import type { HeadSample } from './contract';
import { J, type HandSample, type PoseFrame, type Side } from './types';

/** Generated motion, used for tests and for working on the 3D view without a person or an AirPod. */

const LOOP = 4200;
const ramp = (t: number, a: number, b: number) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * u * (u * (6 * u - 15) + 10);
};
const rad = (d: number) => (d * Math.PI) / 180;

/** Wrist snap inside the loop: centre time, width and size are known, so tests can check them. */
export const SNAP = { at: 2085, sigma: 26, peak: 1450 };
export const ELBOW = { from: 1900, to: 2120 };

export function practiceFrame(t: number, side: Side = 'right'): PoseFrame {
  const p = ((t % LOOP) + LOOP) % LOOP;
  const dip = ramp(p, 900, 1450) - ramp(p, 1560, 1860);
  const hipDip = ramp(p, 900, 1450) - ramp(p, 1620, 1910);
  const flight = Math.min(1, Math.max(0, (p - 1840) / 480));
  const air = 4 * flight * (1 - flight) * 0.32;
  const land = Math.exp(-0.5 * ((p - 2400) / 90) ** 2) * 0.25;

  const knee = rad(172 - 72 * dip - 60 * land);
  const thigh = 0.43, shin = 0.42;
  const lean = rad(4 + 24 * hipDip + 10 * land);
  // Ankle under the hip: solve the leg triangle for hip height.
  const leg = Math.sqrt(thigh ** 2 + shin ** 2 - 2 * thigh * shin * Math.cos(knee));
  const thighTilt = Math.asin((shin * Math.sin(knee)) / leg);
  const base = 0.08 + air;
  const hipY = base + leg;
  const joints = new Array(99).fill(0);
  const put = (i: number, x: number, y: number, z: number) => { joints[i * 3] = x; joints[i * 3 + 1] = y; joints[i * 3 + 2] = z; };

  for (const [sx, h, k, a, he, f] of [
    [-1, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot],
    [1, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot],
  ]) {
    const x = sx * 0.12;
    put(h, x, hipY, 0);
    put(k, x * 1.15, hipY - thigh * Math.cos(thighTilt), thigh * Math.sin(thighTilt));
    put(a, x * 1.1, base, 0);
    put(he, x * 1.1, base - 0.05, -0.05);
    put(f, x * 1.3, base - 0.06 - (air > 0.02 ? 0.05 : 0), 0.15);
  }

  const chestY = hipY + 0.5 * Math.cos(lean), chestZ = 0.5 * Math.sin(lean);
  put(J.nose, 0, chestY + 0.24, chestZ + 0.1);
  put(J.leftEar, 0.07, chestY + 0.25, chestZ);
  put(J.rightEar, -0.07, chestY + 0.25, chestZ);

  const lift = ramp(p, 1450, 1900) - ramp(p, 2900, 3500);
  const extend = ramp(p, ELBOW.from, ELBOW.to) - ramp(p, 2900, 3400);
  const snap = 0.5 * (1 + erf((p - SNAP.at) / (SNAP.sigma * Math.SQRT2))) - ramp(p, 2900, 3400);
  for (const [sx, s, e, w, ix, shoots] of [
    [-1, J.rightShoulder, J.rightElbow, J.rightWrist, J.rightIndex, side === 'right'],
    [1, J.leftShoulder, J.leftElbow, J.leftWrist, J.leftIndex, side === 'left'],
  ] as const) {
    const x = sx * 0.19;
    const up = shoots ? lift : lift * (1 - 0.35 * extend);
    const upper = rad(-75 + 105 * up + (shoots ? 30 * extend : 0));
    const bend = rad(shoots ? 100 - 92 * extend : 90 - 20 * extend);
    const fore = upper + bend;
    // The hand is cocked back, then flips forward over the wrist at release.
    const hand = fore + rad(shoots ? 40 * up - 91 * Math.max(0, snap) : 10);
    put(s, x, chestY, chestZ);
    const ey = chestY + 0.29 * Math.sin(upper), ez = chestZ + 0.29 * Math.cos(upper);
    const wy = ey + 0.26 * Math.sin(fore), wz = ez + 0.26 * Math.cos(fore);
    put(e, x * 1.12, ey, ez);
    put(w, x * 0.95, wy, wz);
    put(ix, x * 0.93, wy + 0.1 * Math.sin(hand), wz + 0.1 * Math.cos(hand));
  }
  return { t, joints, footHeight: air };
}

function erf(x: number): number {
  const k = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * k - 1.453152027) * k) + 1.421413741) * k - 0.284496736) * k + 0.254829592) * k * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

/** The AirPod reading that goes with `practiceFrame`: arm motion plus a wrist snap too short for a camera. */
export function practiceHand(t: number): HandSample {
  const p = ((t % LOOP) + LOOP) % LOOP;
  const h = 4;
  const sweep = (q: number) => 105 * (ramp(q, 1450, 1900) - ramp(q, 2900, 3500)) - 62 * (ramp(q, ELBOW.from, ELBOW.to) - ramp(q, 2900, 3400));
  const arm = Math.abs((sweep(p + h) - sweep(p - h)) / (2 * h)) * 1000;
  return { t, speed: arm + SNAP.peak * Math.exp(-0.5 * ((p - SNAP.at) / SNAP.sigma) ** 2) };
}

/** Stiff-arm swings with an uneven rhythm: the motion used to line up the two clocks. */
const EVEN = (t: number) => (t * 2 * Math.PI) / 1050;
const UNEVEN = (t: number) => EVEN(t) + 1.9 * Math.sin((t * 2 * Math.PI) / 4700);
const swingAngle = (t: number, even: boolean) => -80 + 75 * (1 - Math.cos((even ? EVEN : UNEVEN)(t)));

export function swingFrame(t: number, even = false): PoseFrame {
  const f = practiceFrame(0);
  const a = rad(swingAngle(t, even));
  const [sx, sy, sz] = [0, 1, 2].map((k) => f.joints[J.rightShoulder * 3 + k]);
  const put = (i: number, r: number) => { f.joints[i * 3] = sx; f.joints[i * 3 + 1] = sy + r * Math.sin(a); f.joints[i * 3 + 2] = sz + r * Math.cos(a); };
  put(J.rightElbow, 0.29); put(J.rightWrist, 0.55); put(J.rightIndex, 0.65);
  return { ...f, t };
}

export function swingHand(t: number, even = false): HandSample {
  return { t, speed: Math.abs(swingAngle(t + 2, even) - swingAngle(t - 2, even)) * 250 };
}

/** What a made-up rep looks like. Angles are elbow (push-up) or knee (squat), in degrees. Times are in milliseconds. */
export interface PracticeRep {
  top: number;
  low: number;
  downMs: number;
  /** Pause at the bottom. */
  holdMs: number;
  upMs: number;
  /** Pause at the top before the next rep. */
  restMs: number;
  /** How far the hips sag below the line from shoulder to ankle, in degrees. Push-ups only. */
  sag: number;
}
export const PUSHUP: PracticeRep = { top: 165, low: 80, downMs: 1100, holdMs: 150, upMs: 800, restMs: 550, sag: 4 };
export const SQUAT: PracticeRep = { top: 172, low: 85, downMs: 1200, holdMs: 150, upMs: 900, restMs: 650, sag: 0 };
/** How much the made-up head tilts from the top to the bottom of a rep, in degrees, and its sideways shake in g. */
export const PRACTICE_HEAD = { tilt: 6, shake: 0.03 };

export const repLength = (r: PracticeRep) => r.downMs + r.holdMs + r.upMs + r.restMs;

/** 0 at the top of a rep and 1 at the bottom. Each rep starts with its rest. */
function depth(t: number, r: PracticeRep): number {
  const p = ((t % repLength(r)) + repLength(r)) % repLength(r) - r.restMs;
  const ease = (u: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;
  return ease(p / r.downMs) - ease((p - r.downMs - r.holdMs) / r.upMs);
}

const THIGH = 0.43, SHIN = 0.42, TRUNK = 0.5, UPPER = 0.29, FORE = 0.26;

/** Push-ups seen from the side: head to the right, right arm toward the camera. */
export function pushupFrame(t: number, change: Partial<PracticeRep> = {}): PoseFrame {
  const r = { ...PUSHUP, ...change };
  const reach = (angle: number) => Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(rad(angle)));
  const joints = new Array(99).fill(0);
  const put = (i: number, x: number, y: number, z: number) => { joints[i * 3] = x; joints[i * 3 + 1] = y; joints[i * 3 + 2] = z; };

  // The body turns about the ankles while the hands stay where they are, under the shoulders at the top.
  const body = SHIN + THIGH + TRUNK, ankle = 0.1, wrist = 0.05;
  const handX = Math.sqrt(body ** 2 - (wrist + reach(r.top) - ankle) ** 2);
  const toHand = Math.hypot(handX, wrist - ankle);
  const arm = reach(r.top + (r.low - r.top) * depth(t, r));
  const tilt = Math.acos((body ** 2 + toHand ** 2 - arm ** 2) / (2 * body * toHand)) + Math.atan2(wrist - ankle, handX);
  const [cx, cy] = [Math.cos(tilt), Math.sin(tilt)];
  /** A point this far up the straight line from the ankles, and this far below it. */
  const along = (d: number, below = 0): [number, number] => [d * cx + below * cy - handX / 2, ankle + d * cy - below * cx];

  // Drop the hips until the bend from shoulder to hip to ankle is the wanted number of degrees.
  const legs = SHIN + THIGH, bend = Math.tan(rad(r.sag)), slope = 1 / TRUNK + 1 / legs;
  const drop = bend ? ((Math.sqrt(slope ** 2 + (4 * bend ** 2) / (TRUNK * legs)) - slope) * TRUNK * legs) / (2 * bend) : 0;

  const [sx, sy] = along(body), [hx, hy] = along(legs, drop), [kx, ky] = along(SHIN, (drop * SHIN) / legs), [ax, ay] = along(0);
  const [nx, ny] = along(body + 0.2, 0.1), [ex, ey] = along(body + 0.18);
  put(J.nose, nx, ny, 0);
  for (const [z, s, e, w, ix, h, k, a, he, f, ear] of [
    [1, J.rightShoulder, J.rightElbow, J.rightWrist, J.rightIndex, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot, J.rightEar],
    [-1, J.leftShoulder, J.leftElbow, J.leftWrist, J.leftIndex, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot, J.leftEar],
  ]) {
    put(ear, ex, ey, z * 0.07);
    put(s, sx, sy, z * 0.18);
    put(w, handX / 2, wrist, z * 0.18);
    put(ix, handX / 2 + 0.08, 0.01, z * 0.18);
    put(h, hx, hy, z * 0.11);
    put(k, kx, ky, z * 0.1);
    put(a, ax, ay, z * 0.09);
    put(he, ax - 0.06, ay + 0.03, z * 0.09);
    put(f, ax + 0.03, 0.01, z * 0.09);
    // The elbow points back and out. Its place comes from the two arm lengths.
    const [ux, uy] = [(handX / 2 - sx) / arm, (wrist - sy) / arm];
    const lean = -0.7 * ux;
    const out = [-0.7 - lean * ux, -lean * uy, z * 0.7], size = Math.hypot(...out);
    const near = (UPPER ** 2 + arm ** 2 - FORE ** 2) / (2 * arm), far = Math.sqrt(Math.max(0, UPPER ** 2 - near ** 2));
    put(e, sx + near * ux + (far * out[0]) / size, sy + near * uy + (far * out[1]) / size, z * 0.18 + (far * out[2]) / size);
  }
  return { t, joints, footHeight: 0 };
}

/** Squats seen from the side: facing right, right leg toward the camera. */
export function squatFrame(t: number, change: Partial<PracticeRep> = {}): PoseFrame {
  const r = { ...SQUAT, ...change };
  const joints = new Array(99).fill(0);
  const put = (i: number, x: number, y: number, z: number) => { joints[i * 3] = x; joints[i * 3 + 1] = y; joints[i * 3 + 2] = z; };
  const d = depth(t, r);
  const bend = 180 - (r.top + (r.low - r.top) * d);
  // The knees go forward and the hips go back, so the weight stays over the feet.
  const shin = rad(bend * 0.35), thigh = rad(bend * 0.65), lean = rad(4 + bend * 0.4);
  const kx = SHIN * Math.sin(shin), ky = 0.08 + SHIN * Math.cos(shin);
  const hx = kx - THIGH * Math.sin(thigh), hy = ky + THIGH * Math.cos(thigh);
  const sx = hx + TRUNK * Math.sin(lean), sy = hy + TRUNK * Math.cos(lean);
  const raise = rad(-80 + 75 * d);
  put(J.nose, sx + 0.1, sy + 0.24, 0);
  for (const [z, s, e, w, ix, h, k, a, he, f, ear] of [
    [1, J.rightShoulder, J.rightElbow, J.rightWrist, J.rightIndex, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot, J.rightEar],
    [-1, J.leftShoulder, J.leftElbow, J.leftWrist, J.leftIndex, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot, J.leftEar],
  ]) {
    const arm = (i: number, length: number) => put(i, sx + length * Math.cos(raise), sy + length * Math.sin(raise), z * 0.18);
    put(ear, sx, sy + 0.25, z * 0.07);
    put(s, sx, sy, z * 0.18);
    arm(e, UPPER); arm(w, UPPER + FORE); arm(ix, UPPER + FORE + 0.09);
    put(h, hx, hy, z * 0.11);
    put(k, kx, ky, z * 0.13);
    put(a, 0, 0.08, z * 0.13);
    put(he, -0.05, 0.02, z * 0.13);
    put(f, 0.16, 0.01, z * 0.14);
  }
  return { t, joints, footHeight: 0 };
}

/** What AirPods in the ears would feel during those reps. */
function headFor(frame: typeof pushupFrame, r: PracticeRep, t: number, change: Partial<PracticeRep>): HeadSample {
  const h = 15, all = { ...r, ...change };
  const height = (q: number) => frame(q, change).joints[J.nose * 3 + 1];
  const tilt = (q: number) => -50 + PRACTICE_HEAD.tilt * depth(q, all);
  return {
    t, up: (height(t + h) - 2 * height(t) + height(t - h)) / (h / 1000) ** 2 / 9.81, side: PRACTICE_HEAD.shake,
    pitch: tilt(t), roll: 0, turn: (Math.abs(tilt(t + h) - tilt(t - h)) / (2 * h)) * 1000,
  };
}
export const pushupHead = (t: number, change: Partial<PracticeRep> = {}) => headFor(pushupFrame, PUSHUP, t, change);
export const squatHead = (t: number, change: Partial<PracticeRep> = {}) => headFor(squatFrame, SQUAT, t, change);
