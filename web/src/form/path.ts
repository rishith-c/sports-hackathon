import type { JointName } from '../moves';
import { jointAngle } from '../moves/body';
import { J, sideJoints, type PoseFrame, type Side } from '../types';
import type { Picture } from './types';

export type V = [number, number, number];
export const SIDES: Side[] = ['left', 'right'];
export const place = (f: PoseFrame, i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
export const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const half = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
export const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), h = s.length >> 1; return !s.length ? NaN : s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

const needs = { elbow: ['shoulder', 'elbow', 'wrist'], knee: ['hip', 'knee', 'ankle'], hip: ['shoulder', 'hip', 'knee'], shoulder: ['hip', 'shoulder', 'elbow'] } as const;
/** An angle in degrees. Null when one of its joints lies outside of the picture. */
export function seenAngle(f: Picture, joint: JointName, side: Side): number | null {
  const s = sideJoints(side);
  return f.hidden?.length && needs[joint].some((n) => f.hidden!.includes(s[n])) ? null : jointAngle(f, joint, side);
}
/** Whether the feet are in the picture, so that the height above the floor is real. */
export const feetSeen = (f: Picture) => ![J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].every((i) => f.hidden?.includes(i));

/** Grid for searching through a film, in milliseconds. */
const STEP = 8;
/** Further than this from the nearest picture, a number is not known. */
const BLIND = 150;

/** One number during a film. Read at any moment from a straight line through the pictures around it, so single bad pictures count little. */
export class Path {
  constructor(private readonly t: number[], private readonly y: number[], private readonly blur: number) {}

  private fit(at: number): [y: number, slope: number] {
    const { t, y, blur } = this;
    let low = 0, high = t.length;
    while (low < high) { const m = (low + high) >> 1; if (t[m] < at - blur * 3) low = m + 1; else high = m; }
    let w = 0, wx = 0, wy = 0, wxx = 0, wxy = 0, near = Infinity;
    for (let i = low; i < t.length && t[i] <= at + blur * 3; i++) {
      if (!Number.isFinite(y[i])) continue;
      const x = t[i] - at, k = Math.exp(-0.5 * (x / blur) ** 2);
      near = Math.min(near, Math.abs(x));
      w += k; wx += k * x; wy += k * y[i]; wxx += k * x * x; wxy += k * x * y[i];
    }
    if (near > BLIND) return [NaN, NaN];
    const d = w * wxx - wx * wx;
    return d < 1e-6 ? [wy / w, 0] : [(wxx * wy - wx * wxy) / d, (w * wxy - wx * wy) / d];
  }

  at(t: number) { return this.fit(t)[0]; }
  /** Change in one second. */
  speed(t: number) { return this.fit(t)[1] * 1000; }

  private best(from: number, to: number, better: (a: number, b: number) => boolean) {
    let t = NaN, y = NaN;
    for (let x = from; x <= to; x += STEP) { const v = this.at(x); if (Number.isFinite(v) && (Number.isNaN(y) || better(v, y))) { t = x; y = v; } }
    return { t, y };
  }
  lowest(from: number, to: number) { return this.best(from, to, (a, b) => a < b); }
  highest(from: number, to: number) { return this.best(from, to, (a, b) => a > b); }
  /** First moment after `from` at which `is` holds and still holds `stay` milliseconds later. Null when it never does. */
  first(from: number, to: number, is: (v: number) => boolean, stay = 0): number | null {
    let since: number | null = null;
    for (let x = from; x <= to; x += STEP) {
      if (!is(this.at(x))) { since = null; continue; }
      since ??= x;
      if (x - since >= stay) return since;
    }
    return null;
  }
}

/** A whole film, with any joint of it as a Path. */
export class Film {
  readonly t: number[];
  readonly from: number;
  readonly to: number;
  /** Milliseconds from one picture to the next. */
  readonly gap: number;

  constructor(readonly frames: PoseFrame[]) {
    this.t = frames.map((f) => f.t); this.from = this.t[0]; this.to = this.t[this.t.length - 1];
    this.gap = middle(this.t.slice(1).map((t, i) => t - this.t[i])) || 33;
  }

  path(read: (f: PoseFrame) => number | null, blur = 28) { return new Path(this.t, this.frames.map((f) => read(f) ?? NaN), Math.max(blur, this.gap * 0.7)); }
  angle(joint: JointName, side: Side, blur?: number) { return this.path((f) => seenAngle(f, joint, side), blur); }
  /** Pictures between two moments, never fewer than two. */
  cut(from: number, to: number) { const f = this.frames.filter((x) => x.t >= from && x.t <= to); return f.length > 1 ? f : this.frames.slice(0, 2); }
}

export const hips = (f: PoseFrame) => half(place(f, J.leftHip), place(f, J.rightHip));
export const chest = (f: PoseFrame) => half(place(f, J.leftShoulder), place(f, J.rightShoulder));
/** How far the back is from straight up, in degrees. */
export const lean = (f: PoseFrame) => { const v = minus(chest(f), hips(f)), l = Math.hypot(...v); return l > 0.05 ? Math.acos(Math.max(-1, Math.min(1, v[1] / l))) * (180 / Math.PI) : null; };
/** How far the wrist is above the shoulder, in metres. */
export const raised = (f: PoseFrame, side: Side) => { const s = sideJoints(side); return f.joints[s.wrist * 3 + 1] - f.joints[s.shoulder * 3 + 1]; };

/** Shoulder to hip to knee to ankle, as a share of body height (Winter's tables). */
const LONG_BONES = 0.779;
/** Body height in the metres of the film. Bones keep their length when the body bends, and only look shorter when turned. */
export function stature(frames: PoseFrame[]): number {
  const d = (f: PoseFrame, a: number, b: number) => Math.hypot(...minus(place(f, a), place(f, b)));
  const long = frames.flatMap((f) => SIDES.map((side) => { const s = sideJoints(side); return d(f, s.shoulder, s.hip) + d(f, s.hip, s.knee) + d(f, s.knee, s.ankle); })).filter(Number.isFinite).sort((a, b) => a - b);
  return long[Math.floor(long.length * 0.7)] / LONG_BONES;
}
