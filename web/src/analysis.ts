import { sideJoints, type HandSample, type PoseFrame, type Side } from './types';

const DEG = 180 / Math.PI;

/** Shot window around the moment the elbow extends fastest, in ms. */
export const BEFORE = 1300;
export const AFTER = 800;
export const STEP = 8;

/** Camera frames are noisy, so joint speeds are smoothed over about two frames each side. */
const CAMERA_SIGMA = 32;
/** Lighter smoothing for the camera's view of the hand, so the comparison with the AirPod is fair. */
const HAND_SIGMA = 22;
const MIN_ELBOW_SPEED = 260;

export type LinkName = 'knee' | 'hip' | 'elbow' | 'hand';

export interface Link {
  name: LinkName;
  /** Degrees per second at each grid step. */
  speed: number[];
  peak: number;
  /** Peak time in ms relative to the elbow peak. */
  peakAt: number;
}

export interface Shot {
  side: Side;
  /** Page-clock time of the elbow peak. */
  anchor: number;
  frames: PoseFrame[];
  knee: Link;
  hip: Link;
  elbow: Link;
  /** Hand rotation seen by the camera alone. */
  handCamera: Link;
  /** Hand rotation felt by the AirPod. Null when no AirPod data covered the shot. */
  handAirPod: Link | null;
  jumpCm: number;
  /** Foot height the camera reported while the feet were planted. Zero when the floor estimate is right. */
  planted: number;
  /** True when the shot came from generated practice data and not a person. */
  practice: boolean;
}

export type Vec = [number, number, number];

export function joint(f: PoseFrame, i: number): Vec {
  return [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
}

export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function angleBetween(a: Vec, b: Vec): number {
  const m = Math.hypot(...a) * Math.hypot(...b);
  if (m < 1e-9) return 0;
  return Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / m))) * DEG;
}

export function jointAngle(f: PoseFrame, a: number, at: number, b: number): number {
  const c = joint(f, at);
  return angleBetween(sub(joint(f, a), c), sub(joint(f, b), c));
}

/** Value and slope of y(t) at `at`, from a Gaussian-weighted straight-line fit. Handles uneven frame times. */
export function fitAt(ts: number[], ys: number[], at: number, sigma: number): { value: number; slope: number } {
  let w = 0, wx = 0, wy = 0, wxx = 0, wxy = 0;
  for (let i = 0; i < ts.length; i++) {
    const x = ts[i] - at;
    if (Math.abs(x) > sigma * 3) continue;
    const k = Math.exp(-0.5 * (x / sigma) ** 2);
    w += k; wx += k * x; wy += k * ys[i]; wxx += k * x * x; wxy += k * x * ys[i];
  }
  const d = w * wxx - wx * wx;
  if (d < 1e-6) return { value: w ? wy / w : NaN, slope: 0 };
  const slope = (w * wxy - wx * wy) / d;
  return { value: (wy - slope * wx) / w, slope };
}

export const slopeAt = (ts: number[], ys: number[], at: number, sigma: number): number => fitAt(ts, ys, at, sigma).slope;

function grid(anchor: number): number[] {
  const out: number[] = [];
  for (let t = -BEFORE; t <= AFTER; t += STEP) out.push(anchor + t);
  return out;
}

/** How fast a joint is straightening. Bending counts as zero, since only extension drives the shot. */
function extension(frames: PoseFrame[], a: number, at: number, b: number, times: number[]): number[] {
  const ts = frames.map((f) => f.t);
  const ys = frames.map((f) => jointAngle(f, a, at, b));
  return times.map((t) => Math.max(0, slopeAt(ts, ys, t, CAMERA_SIGMA) * 1000));
}

/** Rotation speed of the line between two joints. */
export function turnSpeed(frames: PoseFrame[], from: number, to: number, times: number[], sigma = CAMERA_SIGMA): number[] {
  const ts = frames.map((f) => f.t);
  const dirs = frames.map((f) => {
    const d = sub(joint(f, to), joint(f, from));
    const m = Math.hypot(...d) || 1;
    return d.map((v) => v / m) as Vec;
  });
  const axes = [0, 1, 2].map((k) => dirs.map((d) => d[k]));
  return times.map((t) => Math.hypot(...axes.map((ys) => slopeAt(ts, ys, t, sigma))) * 1000 * DEG);
}

/** AirPod speed on the grid. Returns null when the samples leave a gap around the release. */
function handOnGrid(samples: HandSample[], times: number[], anchor: number): number[] | null {
  const near = samples.filter((s) => s.t > anchor - 400 && s.t < anchor + 400);
  if (near.length < 12) return null;
  for (let i = 1; i < near.length; i++) if (near[i].t - near[i - 1].t > 130) return null;
  let i = 0;
  return times.map((t) => {
    while (i < samples.length - 2 && samples[i + 1].t < t) i++;
    const a = samples[i], b = samples[i + 1];
    if (!a || !b || t < a.t || t > b.t || b.t - a.t > 130) return 0;
    return a.speed + ((b.speed - a.speed) * (t - a.t)) / (b.t - a.t || 1);
  });
}

function link(name: LinkName, speed: number[], from: number, to: number): Link {
  let best = 0, at = 0;
  speed.forEach((v, i) => {
    const t = -BEFORE + i * STEP;
    if (t >= from && t <= to && v > best) { best = v; at = t; }
  });
  return { name, speed, peak: best, peakAt: at };
}

const middle = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : 0);

/**
 * How far the feet rose above where they were planted just before and just after the shot.
 * Comparing with that moment, and not a fixed floor, keeps a camera that drifts from looking like a jump.
 */
function jumpHeight(frames: PoseFrame[], anchor: number) {
  const feet = (from: number, to: number) => frames.filter((f) => f.t >= anchor + from && f.t <= anchor + to).map((f) => f.footHeight);
  const planted = Math.max(middle(feet(-900, -400)), middle(feet(500, AFTER)));
  const air = feet(-350, 480);
  // Middle of three neighbours, so one bad frame cannot set the height.
  const steady = air.map((_, i) => middle(air.slice(Math.max(0, i - 1), i + 2)));
  return { planted, height: Math.max(0, ...steady.map((h) => h - planted)) };
}

/** Finds the newest shot whose follow-through has finished: a fast elbow extension with the wrist above the shoulder. */
export function findShot(frames: PoseFrame[], side: Side, after: number): number | null {
  if (frames.length < 12) return null;
  const s = sideJoints(side);
  const now = frames[frames.length - 1].t;
  const recent = frames.filter((f) => f.t > now - AFTER - 700);
  const ts = recent.map((f) => f.t);
  const ys = recent.map((f) => jointAngle(f, s.shoulder, s.elbow, s.wrist));
  let best = MIN_ELBOW_SPEED, at: number | null = null;
  for (const f of recent) {
    if (f.t <= after || f.t > now - 120) continue;
    if (joint(f, s.wrist)[1] < joint(f, s.shoulder)[1] + 0.1) continue;
    const v = slopeAt(ts, ys, f.t, CAMERA_SIGMA) * 1000;
    if (v > best) { best = v; at = f.t; }
  }
  return at !== null && now - at >= AFTER ? at : null;
}

export function analyse(all: PoseFrame[], hand: HandSample[], side: Side, roughAnchor: number, practice: boolean): Shot | null {
  const s = sideJoints(side);
  const pad = 200;
  const near = all.filter((f) => Math.abs(f.t - roughAnchor) < 260);
  if (near.length < 5) return null;

  const wide = all.filter((f) => f.t > roughAnchor - BEFORE - pad - 200 && f.t < roughAnchor + AFTER + pad + 200);
  const probe: number[] = [];
  for (let t = roughAnchor - 120; t <= roughAnchor + 120; t += 4) probe.push(t);
  const probeSpeed = extension(wide, s.shoulder, s.elbow, s.wrist, probe);
  const anchor = probe[probeSpeed.indexOf(Math.max(...probeSpeed))];

  const frames = wide.filter((f) => f.t >= anchor - BEFORE - pad && f.t <= anchor + AFTER + pad);
  const times = grid(anchor);
  const airPod = handOnGrid(hand, times, anchor);
  const jump = jumpHeight(frames, anchor);

  return {
    side, anchor, frames, practice,
    knee: link('knee', extension(frames, s.hip, s.knee, s.ankle, times), -800, 200),
    hip: link('hip', extension(frames, s.shoulder, s.hip, s.knee, times), -800, 200),
    elbow: link('elbow', extension(frames, s.shoulder, s.elbow, s.wrist, times), -120, 120),
    handCamera: link('hand', turnSpeed(frames, s.wrist, s.index, times, HAND_SIGMA), -150, 350),
    handAirPod: airPod && link('hand', airPod, -150, 350),
    jumpCm: jump.height * 100, planted: jump.planted,
  };
}

export interface Sync { lag: number; match: number }

/**
 * Finds how far the AirPod clock is from the camera clock by sliding one signal over the other.
 * `lag` is added to AirPod times. `match` is the correlation at that lag, from 0 to 1.
 */
export function findLag(frames: PoseFrame[], hand: HandSample[], side: Side, maxLag = 600): Sync | null {
  if (frames.length < 40 || hand.length < 40) return null;
  const s = sideJoints(side);
  const start = Math.max(frames[0].t, hand[0].t) + maxLag;
  const end = Math.min(frames[frames.length - 1].t, hand[hand.length - 1].t) - maxLag;
  if (end - start < 1500) return null;
  const times: number[] = [];
  for (let t = start; t <= end; t += 10) times.push(t);
  const arm = turnSpeed(frames, s.elbow, s.wrist, times);

  const ts = hand.map((h) => h.t);
  const step = 5;
  const dense: number[] = [];
  let i = 0;
  for (let t = start - maxLag; t <= end + maxLag; t += step) {
    while (i < ts.length - 2 && ts[i + 1] < t) i++;
    const u = Math.min(1, Math.max(0, (t - ts[i]) / (ts[i + 1] - ts[i] || 1)));
    dense.push(hand[i].speed + (hand[i + 1].speed - hand[i].speed) * u);
  }
  // Match the camera's smoothing so both signals have the same shape.
  const r = Math.round((CAMERA_SIGMA * 2) / step);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-0.5 * (((k - r) * step) / CAMERA_SIGMA) ** 2));
  const soft = dense.map((_, k) => {
    let a = 0, w = 0;
    for (let q = -r; q <= r; q++) if (dense[k + q] !== undefined) { a += dense[k + q] * kernel[q + r]; w += kernel[q + r]; }
    return a / w;
  });

  const tried: Sync[] = [];
  for (let lag = -maxLag; lag <= maxLag; lag += step) {
    const other = times.map((t) => soft[Math.round((t - lag - (start - maxLag)) / step)] ?? 0);
    tried.push({ lag, match: correlation(arm, other) });
  }
  // Even swings fit almost as well one swing early or late, so near-ties go to the smallest delay.
  const top = Math.max(...tried.map((s) => s.match));
  return tried
    .filter((s, k) => s.match >= top - 0.04 && s.match >= (tried[k - 1]?.match ?? -1) && s.match >= (tried[k + 1]?.match ?? -1))
    .reduce((x, y) => (Math.abs(y.lag) < Math.abs(x.lag) ? y : x));
}

function correlation(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa * bb === 0 ? 0 : ab / Math.sqrt(aa * bb);
}

/** The body at any moment, blended between the two nearest camera frames. */
export function poseAt(frames: PoseFrame[], t: number): PoseFrame {
  if (t <= frames[0].t) return frames[0];
  for (let i = 1; i < frames.length; i++) {
    if (frames[i].t < t) continue;
    const a = frames[i - 1], b = frames[i];
    const u = (t - a.t) / (b.t - a.t || 1);
    return { t, joints: a.joints.map((v, k) => v + (b.joints[k] - v) * u), footHeight: a.footHeight + (b.footHeight - a.footHeight) * u };
  }
  return frames[frames.length - 1];
}

export function speedAt(l: Link, rel: number): number {
  const i = (rel + BEFORE) / STEP;
  const a = Math.floor(i);
  if (a < 0 || a >= l.speed.length - 1) return 0;
  return l.speed[a] + (l.speed[a + 1] - l.speed[a]) * (i - a);
}
