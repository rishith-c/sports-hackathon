import { J, type HandSample, type PoseFrame, type Side } from './types';

/** Generated jump shots, used for tests and for working on the 3D view without a person or an AirPod. */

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
