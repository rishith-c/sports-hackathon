import { jointAngle, turnSpeed } from '../analysis';
import { J, sideJoints, type HandSample, type PoseFrame, type Side } from '../types';
import type { Part, Step } from './routine';

/**
 * How well the player copied one move. It compares how joints move, not where they are, so height and distance to the camera do not matter.
 * Standing still scores nothing, even when the coach happens to stand still too.
 */

interface Feature { part: Part; /** A change smaller than this is not a movement. In the unit of the feature. */ least: number; /** The share of the coach's movement that counts as all of it. */ enough?: number; of(f: PoseFrame): number }

const at = (f: PoseFrame, i: number, k: number) => f.joints[i * 3 + k];
const middle = (f: PoseFrame, a: number, b: number, k: number) => (at(f, a, k) + at(f, b, k)) / 2;
/** Length of the trunk, so a child and a tall player are measured alike. */
const trunk = (f: PoseFrame) => Math.max(0.2, Math.hypot(...[0, 1, 2].map((k) => middle(f, J.leftShoulder, J.rightShoulder, k) - middle(f, J.leftHip, J.rightHip, k))));
/** Degrees between a limb and straight down. */
const raise = (f: PoseFrame, a: number, b: number) => {
  const d = [0, 1, 2].map((k) => at(f, b, k) - at(f, a, k));
  return (Math.acos(Math.max(-1, Math.min(1, -d[1] / (Math.hypot(...d) || 1)))) * 180) / Math.PI;
};

/** One camera sees a third to a half of an elbow that bends towards it. Measured by filming a body whose real angles are known. */
const ELBOW = 0.35;

export const FEATURES: Feature[] = [
  { part: 'arms', least: 25, of: (f) => raise(f, J.leftShoulder, J.leftElbow) },
  { part: 'arms', least: 25, of: (f) => raise(f, J.rightShoulder, J.rightElbow) },
  { part: 'arms', least: 35, enough: ELBOW, of: (f) => jointAngle(f, J.leftShoulder, J.leftElbow, J.leftWrist) },
  { part: 'arms', least: 35, enough: ELBOW, of: (f) => jointAngle(f, J.rightShoulder, J.rightElbow, J.rightWrist) },
  { part: 'knees', least: 25, of: (f) => raise(f, J.leftHip, J.leftKnee) },
  { part: 'knees', least: 25, of: (f) => raise(f, J.rightHip, J.rightKnee) },
  { part: 'legs', least: 25, of: (f) => jointAngle(f, J.leftHip, J.leftKnee, J.leftAnkle) },
  { part: 'legs', least: 25, of: (f) => jointAngle(f, J.rightHip, J.rightKnee, J.rightAnkle) },
  { part: 'legs', least: 14, of: (f) => (Math.hypot(at(f, J.leftAnkle, 0) - at(f, J.rightAnkle, 0), at(f, J.leftAnkle, 2) - at(f, J.rightAnkle, 2)) / trunk(f)) * 60 },
  { part: 'lean', least: 14, of: (f) => (Math.asin(Math.max(-1, Math.min(1, (middle(f, J.leftShoulder, J.rightShoulder, 0) - middle(f, J.leftHip, J.rightHip, 0)) / trunk(f)))) * 180) / Math.PI },
  { part: 'height', least: 8, of: (f) => (f.footHeight / trunk(f)) * 100 },
];

/** Left and right swapped, as in a mirror. The player lifts the arm on the same side of the screen as the coach. */
const TWINS: [number, number][] = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], ...Array.from({ length: 11 }, (_, i) => [11 + i * 2, 12 + i * 2] as [number, number])];
export function mirror(f: PoseFrame): PoseFrame {
  const joints = f.joints.map((v, i) => (i % 3 === 0 ? -v : v));
  for (const [a, b] of TWINS) for (let k = 0; k < 3; k++) [joints[a * 3 + k], joints[b * 3 + k]] = [joints[b * 3 + k], joints[a * 3 + k]];
  return { ...f, joints };
}

export type Mark = 'great' | 'good' | 'almost' | 'missed';
export interface Verdict {
  /** 0 to 100. */
  points: number;
  mark: Mark;
  /** Milliseconds behind the coach. Negative is ahead. Null when there was too little movement to tell. */
  late: number | null;
  /** The part of the body that was furthest from the coach, when it cost points. */
  part: Part | null;
  /** That part moved less than the coach's, or it moved enough at the wrong moment. */
  why: 'small' | 'shape' | null;
}

const spread = (v: number[]) => { let lo = Infinity, hi = -Infinity; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Reads a list of numbers at any time in between. */
function sample(ts: number[], ys: number[], t: number) {
  let lo = 0, hi = ts.length - 1;
  if (t <= ts[0]) return ys[0];
  if (t >= ts[hi]) return ys[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= t) lo = m; else hi = m; }
  return ys[lo] + ((ys[hi] - ys[lo]) * (t - ts[lo])) / (ts[hi] - ts[lo]);
}

/** How alike two curves are: 1 is the same shape, 0 is nothing in common. */
function alike(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa && bb ? Math.max(0, ab / Math.sqrt(aa * bb)) : 0;
}

/** Cameras are always a little behind, and so are people. This much is free. */
export const FREE = 130;
const FURTHEST = 450, STEP = 30;
export const markFor = (points: number): Mark => (points >= 80 ? 'great' : points >= 60 ? 'good' : points >= 35 ? 'almost' : 'missed');

/**
 * Judges one move. Both lists are on the same clock in milliseconds. The player's frames should go on for half a second after the move.
 * `usual` is how late this camera and player normally are, so a slow camera is not punished twice.
 */
export function judge(coach: PoseFrame[], player: PoseFrame[], usual = 0): Verdict {
  const nothing: Verdict = { points: 0, mark: 'missed', late: null, part: null, why: null };
  if (coach.length < 4 || player.length < 6) return nothing;
  const from = coach[0].t, to = coach[coach.length - 1].t;
  // A player who was in the picture for less than half of the move cannot be judged.
  const seen = player.filter((f) => f.t >= from && f.t <= to + FURTHEST);
  if (seen.length < 6 || seen[seen.length - 1].t - seen[0].t < (to - from) * 0.5) return nothing;
  const ct = coach.map((f) => f.t), pt = player.map((f) => f.t), looking = player.map(mirror);
  const parts = FEATURES.map((k) => {
    const c = coach.map((f) => k.of(f)), size = spread(c);
    return { part: k.part, c, size, enough: k.enough ?? 0.75, weight: size >= k.least ? Math.min(3, size / k.least) : 0, p: looking.map((f) => k.of(f)) };
  }).filter((k) => k.weight > 0);
  if (!parts.length) return nothing;
  const total = parts.reduce((s, k) => s + k.weight, 0);

  let best = { score: -1, late: 0, each: [] as { part: Part; shape: number; size: number; weight: number }[] };
  for (let late = -FURTHEST; late <= FURTHEST; late += STEP) {
    let score = 0;
    const each = parts.map((k) => {
      const p = ct.map((t) => sample(pt, k.p, t + late)), size = Math.min(1, spread(p) / (k.size * k.enough)), shape = alike(k.c, p);
      score += (k.weight / total) * size * shape;
      return { part: k.part, shape, size, weight: k.weight };
    });
    // Equal scores go to the smaller delay.
    score -= Math.abs(late - usual) * 1e-5;
    if (score > best.score) best = { score, late, each };
  }
  const moved = best.each.reduce((s, k) => s + (k.weight / total) * k.size, 0);
  if (moved < 0.2) return nothing;
  const off = Math.max(0, Math.abs(best.late - usual) - FREE), timing = Math.max(0.4, 1 - off / 500);
  // 0.9 of the coach's shape is as good as a person gets from one camera.
  const points = Math.round(Math.min(1, Math.max(0, best.score) / 0.88) * timing * 100);
  const worst = best.each.map((k) => ({ ...k, lost: k.weight * (1 - k.size * k.shape) })).sort((a, b) => b.lost - a.lost)[0];
  const cost = worst.lost / total > 0.07;
  return { points, mark: markFor(points), late: best.late, part: cost ? worst.part : null, why: cost ? (worst.size < 0.75 ? 'small' : 'shape') : null };
}

/** One thing to do better, in a few words. */
export function hint(v: Verdict, usual = 0, step?: Step): string | null {
  if (v.mark === 'great') return null;
  if (v.late === null) return 'Move with the coach';
  const off = v.late - usual;
  if (Math.abs(off) > FREE + 60) return off > 0 ? 'A bit earlier' : 'A bit later';
  if (!v.part) return null;
  const small: Record<Part, string> = { arms: 'Bigger arms', legs: 'Go lower', knees: 'Knees higher', lean: 'Lean further', height: 'Jump higher' };
  const shape: Record<Part, string> = { arms: 'Watch the arms', legs: 'Watch the legs', knees: 'Watch the knees', lean: 'Watch the body', height: 'Watch the jump' };
  if (v.why === 'small' && (v.part === 'legs' || v.part === 'knees') && step) return step.more;
  return v.why === 'small' ? small[v.part] : shape[v.part];
}

/**
 * Height of a jump from its time in the air, in centimetres, with how far off it can be. The camera sees take-off and landing only to the nearest frame.
 * The floor is read before and after the jump, because people land a little nearer to the camera or further from it than where they left.
 */
export function jumpHeight(frames: PoseFrame[]): { cm: number; error: number } | null {
  const UP = 0.035, FAST = 0.35; // Metres, and metres a second: feet this slow are standing.
  if (frames.length < 6) return null;
  const h = frames.map((f) => f.footHeight), top = h.indexOf(Math.max(...h));
  /** From the top outwards to where the feet stop falling, and then the moment they pass the line just above that floor. */
  const edge = (way: 1 | -1): number | null => {
    let i = top;
    for (; frames[i + way]; i += way) {
      const speed = (h[i] - h[i + way]) / (Math.abs(frames[i + way].t - frames[i].t) / 1000);
      if (Math.abs(frames[i].t - frames[top].t) > 60 && speed < FAST) break;
    }
    const line = h[i] + UP;
    if (h[top] < line) return null;
    for (let k = i; k !== top; k -= way) if (h[k - way] >= line) return frames[k].t + ((line - h[k]) / (h[k - way] - h[k])) * (frames[k - way].t - frames[k].t);
    return null;
  };
  const from = edge(-1), to = edge(1);
  if (from === null || to === null) return null;
  const air = (to - from) / 1000;
  if (air < 0.15 || air > 0.95) return null;
  const inside = frames.filter((f) => f.t >= from && f.t <= to).length, gap = inside > 1 ? air / inside : 0.033;
  // The clock runs only while the feet are above that line, so the line itself is added again.
  // Take-off and landing can each be a frame off.
  return { cm: (9.81 * air * air * 100) / 8 + UP * 100, error: Math.max(1, (9.81 * air * gap * 100) / 2) };
}

/**
 * The same judgement from one AirPod in the hand, without any camera: does the hand turn when the coach's forearm turns?
 * `side` is the player's hand. In a mirror that is the coach's other one.
 */
export function judgeHand(coach: PoseFrame[], hand: HandSample[], side: Side, usual = 0): Verdict | null {
  if (coach.length < 8) return null;
  const from = coach[0].t, to = coach[coach.length - 1].t, inside = hand.filter((s) => s.t >= from - FURTHEST && s.t <= to + FURTHEST);
  if (inside.length < 20) return null;
  const arm = sideJoints(side === 'left' ? 'right' : 'left'), times: number[] = [];
  for (let t = from; t <= to; t += 25) times.push(t);
  const c = turnSpeed(coach, arm.elbow, arm.wrist, times), top = Math.max(...c);
  // In a squat the hands hardly turn, so the AirPod has nothing to say about it.
  if (top < 120) return null;
  const ts = inside.map((s) => s.t), ys = inside.map((s) => s.speed);
  let best = { score: -1, late: 0, size: 0 };
  for (let late = -FURTHEST; late <= FURTHEST; late += 15) {
    const p = times.map((t) => mean([-30, 0, 30].map((d) => sample(ts, ys, t + late + d)))), size = Math.min(1, Math.max(...p) / (top * 0.6)), score = size * alike(c, p) - Math.abs(late - usual) * 1e-5;
    if (score > best.score) best = { score, late, size };
  }
  if (best.size < 0.2) return { points: 0, mark: 'missed', late: null, part: null, why: null };
  const timing = Math.max(0.4, 1 - Math.max(0, Math.abs(best.late - usual) - FREE) / 500), points = Math.round(Math.min(1, Math.max(0, best.score) / 0.8) * timing * 100);
  return { points, mark: markFor(points), late: best.late, part: points < 80 ? 'arms' : null, why: points < 80 ? (best.size < 0.75 ? 'small' : 'shape') : null };
}

/** The camera sees the whole body, so it counts three times as much as the hand. */
export function together(camera: Verdict | null, hand: Verdict | null): Verdict {
  if (!camera || !hand) return camera ?? hand ?? { points: 0, mark: 'missed', late: null, part: null, why: null };
  const points = Math.round(camera.points * 0.75 + hand.points * 0.25);
  return { ...camera, points, mark: markFor(points) };
}

/** The whole game: points, runs of good moves, and stars. */
export class Tally {
  points = 0;
  run = 0;
  longest = 0;
  verdicts: Verdict[] = [];
  /** How late this player usually is. It settles over the first few moves. */
  usual = 0;

  constructor(readonly total: number) {}

  add(v: Verdict) {
    this.verdicts.push(v);
    this.run = v.points >= 60 ? this.run + 1 : 0;
    this.longest = Math.max(this.longest, this.run);
    this.points += v.points;
    const lates = this.verdicts.filter((x) => x.late !== null && x.points >= 35).map((x) => x.late!).sort((a, b) => a - b);
    // Only the first quarter second counts as the camera's fault.
    if (lates.length >= 2) this.usual = Math.max(0, Math.min(250, lates[lates.length >> 1]));
  }

  /** 0 to 1 of everything that could be won. */
  get share() { return this.total ? this.points / (this.total * 100) : 0; }
  /** Three at most, like the rest of the app. */
  get stars(): 0 | 1 | 2 | 3 { const s = this.share; return s >= 0.8 ? 3 : s >= 0.6 ? 2 : s >= 0.35 ? 1 : 0; }
}
