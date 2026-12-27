import type { Attempt, Skill } from '../form/types';
import type { Grip } from '../game/body';
import { J, type PoseFrame } from '../types';
import { DEMOS, filmOf, type Demo, type Prop } from './demos';
import type { V } from './puppet';
import { shotOf } from './shooters';

/** What one body does over time, in milliseconds on its own clock. */
export interface Track {
  from: number; to: number; moments: { label: string; t: number }[];
  at(t: number): Shot;
  props?: Prop[];
  /** Runs round and round without a gap. */
  loops: boolean;
  /** Faces the basket and shoots a ball at it. */
  hoop: boolean;
}
export interface Shot { pose: PoseFrame; ball?: V | null; size?: number; axis?: V; spin?: number; scored?: number | null; hands?: { right: Grip; left: Grip } }

export function shotTrack(id: string): Track {
  const s = shotOf(id);
  return { from: s.from * 1000, to: s.to * 1000, moments: s.moments.map((m) => ({ ...m, t: m.t * 1000 })), at: (t) => s.at(t / 1000), loops: false, hoop: true };
}

// A recording normally has 10–60 pictures per second. Hold the last known
// pose through a tracking dropout, and never use the other side for velocity.
const MAX_STEP = 150;

/** Shape-preserving Hermite tangent, with the actual time between pictures.
 * Stop at a change of direction so the foot cannot sink past its landing. */
function tangent(left: number, right: number, before: number, after: number) {
  if (left * right <= 0) return 0;
  return 3 * (before + after) / ((before + 2 * after) / left + (2 * before + after) / right);
}

/** Smooth only the rendered movement. The grader and marks keep the original film. */
function replayAt(frames: PoseFrame[], t: number): PoseFrame {
  let lo = 0, hi = frames.length - 1;
  if (t <= frames[lo].t) return frames[lo];
  if (t >= frames[hi].t) return frames[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = frames[lo], b = frames[hi], dt = b.t - a.t;
  if (a.t === t) return a;
  if (dt > MAX_STEP || dt <= 0) return { ...a, t };
  const prev = frames[lo - 1], next = frames[hi + 1];
  const before = prev ? a.t - prev.t : 0, after = next ? next.t - b.t : 0;
  const u = (t - a.t) / dt, w = u * u * (3 - 2 * u), l = dt * u * (1 - u) ** 2, r = dt * u * u * (u - 1);
  const between = (x: number, y: number, p?: number, q?: number) => {
    if (x === y) return x;
    const speed = (y - x) / dt;
    const entry = p !== undefined && before > 0 && before <= MAX_STEP ? tangent((x - p) / before, speed, before, dt) : speed;
    const exit = q !== undefined && after > 0 && after <= MAX_STEP ? tangent(speed, (q - y) / after, dt, after) : speed;
    return x + (y - x) * w + l * entry + r * exit;
  };
  return {
    t, joints: a.joints.map((v, k) => between(v, b.joints[k], prev?.joints[k], next?.joints[k])),
    footHeight: between(a.footHeight, b.footHeight, prev?.footHeight, next?.footHeight),
  };
}

export function attemptTrack(a: Attempt): Track {
  return { from: a.frames[0].t, to: a.frames[a.frames.length - 1].t, moments: a.moments, at: (t) => ({ pose: replayAt(a.frames, t) }), loops: false, hoop: a.skill === 'shot' };
}

// Reuse the exact simulated attempt the court uses to align the two bodies.
// Player-specific variants must never overwrite the generic teacher.
const demoChecks = new Map<string, Attempt['values']>();
export const demoValues = (skill: string) => demoChecks.get(skill);

// Side-on reveals both elbow depth and body line for a push-up.
const FAR = ['throw', 'plank', 'climber'];
/** The named moments of a demonstration are found by the app's own finder, so they carry the same names as the player's. */
function momentsOf(skill: Skill | undefined, d: Demo, key: string) {
  if (!skill) return [];
  const long = d.long * 1000;
  for (const aside of FAR.includes(skill.id) ? [false, true] : [true, false]) {
    try {
      const rounds = d.long < 2 ? 5 : 3, all = skill.find(filmOf(d, rounds, aside, 50), {});
      // One out of the middle, moved into the first round.
      const one = all.find((a) => a.moments.length > 1 && a.moments[0].t >= long * 0.98 && a.moments[a.moments.length - 1].t < long * (rounds - 0.5)) ?? all[0];
      if (!one) continue;
      if (d === DEMOS[skill.id] || key !== skill.id) demoChecks.set(key, { ...one.values });
      const base = Math.floor(one.moments[0].t / long) * long, out = one.moments.map((m) => ({ label: m.label, t: m.t - base }));
      return out[out.length - 1].t <= long ? out : out.map((m) => ({ ...m, t: m.t % long })).sort((a, b) => a.t - b.t);
    } catch { /* Without names it still moves. */ }
  }
  return [];
}

const known = new Map<string, Track>();
/** The app's own demonstration of a movement, or a player's version of it with `pace`: less than 1 is quicker. */
export function demoTrack(id: string, skill: Skill | undefined, demo: Demo | undefined = DEMOS[id], key = id): Track | null {
  if (id === 'shot') return shotTrack('klay');
  if (!demo) return null;
  let t = known.get(key);
  if (!t) {
    const long = demo.long, held = (s: number, pose: PoseFrame): Shot => {
      const b = demo.ball?.(s) ?? null, on = demo.hold?.(s) ?? [0, 0];
      return { pose, ball: b?.at ?? null, size: b?.size, axis: [1, 0, 0], spin: b ? s * 9 : 0, hands: b && demo.hold ? { left: { ball: b.at, hold: on[0] }, right: { ball: b.at, hold: on[1] } } : undefined };
    };
    t = { from: 0, to: long * 1000, moments: momentsOf(skill, demo, key), at: (ms) => { const s = (((ms / 1000) % long) + long) % long; return held(s, demo.pose(s)); }, props: demo.props, loops: true, hoop: false };
    known.set(key, t);
  }
  return t;
}

/** The partner's clock from the player's, so that both reach each named moment together. Before the first and after the last one it runs at real speed. */
export function together(mine: Track, theirs: Track): (t: number) => number {
  const pairs = mine.moments.flatMap((m) => { const o = theirs.moments.find((x) => x.label === m.label); return o ? [[m.t, o.t] as const] : []; }).sort((a, b) => a[0] - b[0])
    .filter((p, i, all) => i === 0 || (p[0] - all[i - 1][0] > 40 && p[1] - all[i - 1][1] > 40));
  if (!pairs.length) { const k = (theirs.to - theirs.from) / Math.max(1, mine.to - mine.from); return (t) => theirs.from + (t - mine.from) * k; }
  return (t) => {
    if (t <= pairs[0][0]) return pairs[0][1] + (t - pairs[0][0]);
    for (let i = 1; i < pairs.length; i++) if (t <= pairs[i][0]) { const [a, b] = [pairs[i - 1], pairs[i]]; return a[1] + ((t - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); }
    const last = pairs[pairs.length - 1]; return last[1] + (t - last[0]);
  };
}

/** How far to turn a filmed body so that it faces +z like everybody else: its left goes to +x. When it lies on its side the chest decides. */
export function turnOf(frames: PoseFrame[]): number {
  let left = [0, 0, 0], up = [0, 0, 0];
  for (const f of frames) {
    const d = (a: number, b: number) => [0, 1, 2].map((k) => f.joints[a * 3 + k] - f.joints[b * 3 + k]);
    const s = d(J.leftShoulder, J.rightShoulder), h = d(J.leftHip, J.rightHip), u = d(J.leftShoulder, J.leftHip), w = d(J.rightShoulder, J.rightHip);
    left = left.map((v, k) => v + s[k] + h[k]); up = up.map((v, k) => v + u[k] + w[k]);
  }
  const flat = Math.hypot(left[0], left[2]), chest = [left[1] * up[2] - left[2] * up[1], 0, left[0] * up[1] - left[1] * up[0]];
  return flat > Math.abs(left[1]) ? Math.atan2(left[2], left[0]) : -Math.atan2(chest[0], chest[2]);
}

/** Where a body is over the whole track, turned by `yaw`: smallest and largest x, y and z. */
export function reachOf(track: Track, yaw = 0): { min: V; max: V } {
  const min: V = [Infinity, 0, Infinity], max: V = [-Infinity, 0, -Infinity], c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i <= 24; i++) {
    const { joints } = track.at(track.from + ((track.to - track.from) * i) / 24).pose;
    for (let j = 0; j < 99; j += 3) {
      const p = [joints[j] * c + joints[j + 2] * s, joints[j + 1], -joints[j] * s + joints[j + 2] * c];
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k] - (k === 1 ? 0 : 0.08)); max[k] = Math.max(max[k], p[k] + (k === 1 ? 0.12 : 0.08)); }
    }
  }
  return { min, max };
}
