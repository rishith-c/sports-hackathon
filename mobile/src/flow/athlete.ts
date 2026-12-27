import type { Exercise, Place } from '../../../web/src/contract';
import { J, type PoseFrame } from '../../../web/src/types';
import type { AirPodsEvent, BodyEvent } from '../link';

/**
 * A made-up athlete with known depth and timing. Practice mode plays it, and the tests measure the rep counter with it.
 * Seen from the side, facing right (+x). Head acceleration is worked out from the head's own movement, so the body and
 * the AirPods always tell the same story.
 */

type P = [number, number];
/** One side of the body in the picture plane, in metres, plus which way the face points (0 ahead, -90 at the floor). */
export interface Pose { ankle: P; knee: P; hip: P; shoulder: P; elbow: P; wrist: P; toe: P; head: number; sway: number; farHand?: number }

type Rise = 'pushup' | 'squat';

const UPPER = 0.29, FORE = 0.26, TORSO = 0.5, THIGH = 0.43, SHIN = 0.42, LEG = THIGH + SHIN, G = 9.81;
const rad = (d: number) => (d * Math.PI) / 180;
const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k];
const mix = (a: P, b: P, u: number): P => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

/** Third corner of a triangle from a to b: `fromA` away from a, `fromB` away from b, on the given side of the line. */
function corner(a: P, b: P, fromA: number, fromB: number, side: 1 | -1): P {
  const d = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const along = (fromA ** 2 - fromB ** 2 + d ** 2) / (2 * d), off = Math.sqrt(Math.max(0, fromA ** 2 - along ** 2)) * side;
  const u: P = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  return [a[0] + u[0] * along - u[1] * off, a[1] + u[1] * along + u[0] * off];
}
const span = (a: number, b: number, deg: number) => Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(rad(deg)));

export const TOP = { pushup: 168, squat: 172 } as const;
const HAND: P = [0, 0.04], FOOT_Y = 0.12;
const footX = -Math.sqrt(LEG_LINE(5) ** 2 - (HAND[1] + span(UPPER, FORE, TOP.pushup) - FOOT_Y) ** 2);
function LEG_LINE(line: number) { return span(TORSO, LEG, 180 - line); }

/** Push-up with this elbow angle, and the hips this many degrees off the line from shoulder to ankle. */
export function pushup(elbow: number, line = 5): Pose {
  const ankle: P = [footX, FOOT_Y];
  const shoulder = corner(ankle, HAND, LEG_LINE(line), span(UPPER, FORE, elbow), 1);
  const hip = corner(shoulder, ankle, TORSO, LEG, 1);
  return {
    ankle, hip, shoulder, wrist: HAND, knee: mix(hip, ankle, THIGH / LEG), elbow: corner(shoulder, HAND, UPPER, FORE, -1),
    toe: [footX + 0.04, 0.02], head: -78, sway: 0,
  };
}

export function squat(knee: number): Pose {
  const bend = 180 - knee, ankle: P = [-0.6, 0.09];
  const k = add(ankle, [Math.sin(rad(bend * 0.4)), Math.cos(rad(bend * 0.4))], SHIN);
  const hip = add(k, [-Math.sin(rad(bend * 0.6)), Math.cos(rad(bend * 0.6))], THIGH);
  const shoulder = add(hip, [Math.sin(rad(bend * 0.4)), Math.cos(rad(bend * 0.4))], TORSO);
  const reach = Math.min(1, bend / 60);
  const elbow = add(shoulder, [Math.sin(rad(8 + 62 * reach)), -Math.cos(rad(8 + 62 * reach))], UPPER);
  return { ankle, knee: k, hip, shoulder, elbow, wrist: add(elbow, [Math.sin(rad(20 + 65 * reach)), -Math.cos(rad(20 + 65 * reach))], FORE), toe: [-0.4, 0.02], head: -5, sway: 0 };
}

/** Poses between the movements: getting down, resting, lying flat. */
export const KEY = {
  stand: squat(174),
  crouch: { ...squat(70), wrist: [0, 0.05], elbow: [-0.12, 0.3], head: -40 } as Pose,
  hands: { ankle: [-0.95, 0.08], knee: [-0.55, 0.06], hip: [-0.5, 0.49], shoulder: [-0.02, 0.58], elbow: [-0.03, 0.3], wrist: HAND, toe: [-1.05, 0.02], head: -70, sway: 0 } as Pose,
  kneel: { ankle: [-0.95, 0.08], knee: [-0.55, 0.06], hip: [-0.75, 0.42], shoulder: [-0.62, 0.92], elbow: [-0.52, 0.65], wrist: [-0.4, 0.45], toe: [-1.05, 0.02], head: -15, sway: 0 } as Pose,
  flat: { ankle: [footX, 0.08], knee: [footX + 0.42, 0.08], hip: [footX + 0.85, 0.12], shoulder: [0.02, 0.14], elbow: [-0.2, 0.2], wrist: [-0.02, 0.05], toe: [footX - 0.1, 0.02], head: -85, sway: 0 } as Pose,
} as const;

export function blend(a: Pose, b: Pose, u: number): Pose {
  const m = (k: 'ankle' | 'knee' | 'hip' | 'shoulder' | 'elbow' | 'wrist' | 'toe') => mix(a[k], b[k], u);
  return {
    ankle: m('ankle'), knee: m('knee'), hip: m('hip'), shoulder: m('shoulder'), elbow: m('elbow'), wrist: m('wrist'), toe: m('toe'),
    head: a.head + (b.head - a.head) * u, sway: a.sway + (b.sway - a.sway) * u, farHand: (a.farHand ?? 0) + ((b.farHand ?? 0) - (a.farHand ?? 0)) * u,
  };
}

/** How a person gets from still to still. steady is an even pace with soft ends, the way people lower themselves slowly. */
export type Shape = 'swing' | 'smooth' | 'steady';
export function ease(u: number, shape: Shape): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (shape === 'swing') return (1 - Math.cos(Math.PI * u)) / 2;
  if (shape === 'smooth') return u * u * u * (u * (6 * u - 15) + 10);
  const r = 0.2, v = 1 / (1 - r);
  if (u < r) return (v * u * u) / (2 * r);
  if (u > 1 - r) return 1 - (v * (1 - u) ** 2) / (2 * r);
  return v * (u - r / 2);
}

/** One repetition with everything about it decided in advance. */
export interface RepPlan {
  low: number; line: number; downMs: number; upMs: number;
  /** Still time at the bottom, and at the top after the rep. */
  pauseMs: number; topMs: number;
  /** Average sideways shake in g, and head tilt in degrees. */
  shake: number; tilt: number; shape: Shape;
}
export const GOOD: RepPlan = { low: 80, line: 5, downMs: 1300, upMs: 900, pauseMs: 80, topMs: 500, shake: 0.02, tilt: 4, shape: 'swing' };

export interface JumpPlan {
  /** Time in the air. It decides the height. */
  flightMs: number;
  /** Forward speed in the air, in metres a second. 0 is straight up. */
  speed: number;
  /** Knee angles: bottom of the dip, at take-off, softest point of the landing. How much the knees bend in the air. */
  low: number; extend: number; land: number; tuck: number;
  /** How far the arms swing back, in degrees. */
  arms: number;
  downMs: number;
}
export const GOOD_JUMP: Record<'highjump' | 'broadjump', JumpPlan> = {
  highjump: { flightMs: 550, speed: 0, low: 92, extend: 172, land: 105, tuck: 12, arms: 58, downMs: 620 },
  broadjump: { flightMs: 470, speed: 2.7, low: 88, extend: 168, land: 98, tuck: 45, arms: 65, downMs: 650 },
};
/** When things happened in a made-up jump. Angles are read from the clean frames, see jump tests. */
export interface JumpTruth extends JumpPlan { start: number; bottom: number; takeoff: number; landed: number; end: number; distanceCm: number; takeoffAngle: number }

/** What really happened, to compare the measurements with. */
export interface Truth extends RepPlan { start: number; bottom: number; end: number }

const heightOf = (exercise: Rise, angle: number) => (exercise === 'pushup' ? span(UPPER, FORE, angle) : squat(angle).hip[1]);
/** The joint angle that puts the shoulders (or hips) at this height. */
function angleFor(exercise: Rise, height: number): number {
  let a = 20, b = 179;
  for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (heightOf(exercise, m) < height) a = m; else b = m; }
  return (a + b) / 2;
}

/** A curve with a given place, speed and acceleration at both ends. */
function curve(ms: number, a: [number, number, number], b: [number, number, number]) {
  const T = ms / 1000, d = b[0] - a[0] - a[1] * T - (a[2] * T * T) / 2, v = b[1] - a[1] - a[2] * T, c = b[2] - a[2];
  const c3 = (10 * d - 4 * v * T + (c * T * T) / 2) / T ** 3, c4 = (-15 * d + 7 * v * T - c * T * T) / T ** 4, c5 = (6 * d - 3 * v * T + (c * T * T) / 2) / T ** 5;
  return (t: number) => { const x = t / 1000; return a[0] + a[1] * x + (a[2] * x * x) / 2 + c3 * x ** 3 + c4 * x ** 4 + c5 * x ** 5; };
}
/** Straight lines between known moments, with soft corners. */
const keyed = (points: [number, number][]) => (t: number) => {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i], [t0, v0] = points[i - 1];
    if (t < t1) return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0), 'smooth');
  }
  return points[points.length - 1][1];
};

const AHEAD = 0.2, BEHIND = 0.07, FOOT = Math.hypot(AHEAD, 0.07), FLAT_FOOT = Math.atan2(-0.07, AHEAD), ANKLE_Y = 0.09, LEAP = 0.08;

/** A whole jump as physics: a push that ends at take-off speed, free fall in the air, and legs that catch the landing. */
function jumpPiece(p: JumpPlan, x0: number, from: number): { truth: JumpTruth; at(t: number): Pose; endX: number } {
  const far = p.speed > 0.5, T = p.flightMs / 1000;
  const rel = (knee: number): P => { const s = squat(knee); return [s.hip[0] - s.ankle[0], s.hip[1] - s.ankle[1]]; };
  const toe0: P = [x0 + AHEAD, 0.02];
  const lifted = (lift: number): P => { const y = ANKLE_Y + lift; return [toe0[0] - Math.sqrt(FOOT ** 2 - (y - 0.02) ** 2), y]; };
  const footDown = far ? 12 : Math.asin((0.02 - ANKLE_Y - 0.06) / FOOT) / rad(1);
  // A stiff landing comes down on nearly straight legs, close under the body.
  const stiff = Math.max(0, Math.min(1, (p.land - 112) / 25)), catchMs = 240 - 125 * stiff;
  const lean0 = far ? 30 : 1, lean1 = far ? -34 + 22 * stiff : -2, kneeDown = (far ? 150 : 162) + 14 * stiff;
  const legAt = (knee: number, lean: number): P => { const l = span(THIGH, SHIN, knee); return [l * Math.sin(rad(lean)), l * Math.cos(rad(lean))]; };
  const stand = add([x0, ANKLE_Y], rel(174)), dip = add([x0, ANKLE_Y], rel(p.low)), off = add(lifted(LEAP), legAt(p.extend, lean0));
  const downAnkle = far ? ANKLE_Y : ANKLE_Y + 0.06, yl = downAnkle + legAt(kneeDown, lean1)[1];
  const vy = (yl - off[1]) / T + (G * T) / 2, upMs = Math.min(420, Math.max(180, (1900 * (off[1] - dip[1])) / vy));
  const bottom = from + p.downMs, takeoff = bottom + upMs, landed = takeoff + p.flightMs, caught = landed + catchMs, end = caught + 700;
  const touch: P = [off[0] + p.speed * T, yl], ankle1: P = [touch[0] - legAt(kneeDown, lean1)[0], downAnkle];
  // The foot rolls flat over the heel, or over the toes, whichever landed first.
  const down: Pose = { ...KEY.stand, ankle: ankle1, toe: add(ankle1, [Math.cos(rad(footDown)), Math.sin(rad(footDown))], FOOT) };
  const rest: P = [far ? heelOf(down)[0] + BEHIND : down.toe[0] - AHEAD, ANKLE_Y];
  const soft = add(rest, rel(p.land)), up = add(rest, rel(174));
  const push = Math.min((1.5 * vy) / (upMs / 1000), (12 * (stand[1] - dip[1])) / (p.downMs / 1000) ** 2), pull = Math.min(2 * p.speed, (8 * Math.abs(dip[0] - stand[0])) / (p.downMs / 1000) ** 2);
  const hipX = [curve(p.downMs, [stand[0], 0, 0], [dip[0], 0, pull]), curve(upMs, [dip[0], 0, pull], [off[0], p.speed, 0]), (t: number) => off[0] + (p.speed * t) / 1000, curve(catchMs, [touch[0], p.speed, 0], [soft[0], 0, 0]), curve(700, [soft[0], 0, 0], [up[0], 0, 0])];
  const hipY = [curve(p.downMs, [stand[1], 0, 0], [dip[1], 0, push]), curve(upMs, [dip[1], 0, push], [off[1], vy, -G]), (t: number) => off[1] + (vy * t) / 1000 - (G * (t / 1000) ** 2) / 2, curve(catchMs, [yl, vy - G * T, -G], [soft[1], 0, 9]), curve(700, [soft[1], 0, 9], [up[1], 0, 0])];
  const edges = [from, bottom, takeoff, landed, caught];
  const trunk = keyed([[from, 2], [bottom, 38], [takeoff, far ? 24 : 3], [landed, far ? 30 : 8], [caught, 32], [end, 2]]);
  const arm = keyed([[from, 6], [bottom - 120, -p.arms], [takeoff, 150], [takeoff + p.flightMs * 0.5, 158], [caught, 40], [end, 6]]);
  const foot = keyed([[takeoff, Math.asin((0.02 - ANKLE_Y - LEAP) / FOOT) / rad(1)], [landed, footDown], [landed + 70, FLAT_FOOT / rad(1)]]);
  const at = (t: number): Pose => {
    let i = edges.length - 1;
    while (i > 0 && t < edges[i]) i--;
    const s = Math.max(0, Math.min(t, end) - edges[i]), hip: P = [hipX[i](s), hipY[i](s)];
    let ankle: P, toe: P;
    if (t < takeoff) { ankle = lifted(LEAP * Math.max(0, 1 - (takeoff - t) / 90) ** 2.5); toe = toe0; } else {
      if (t < landed) {
        const u = (t - takeoff) / p.flightMs, bend = p.extend + (kneeDown - p.extend) * ease(u, 'smooth') - p.tuck * Math.sin(Math.PI * u) ** 2;
        const l = legAt(bend, lean0 + (lean1 - lean0) * ease(u, 'smooth'));
        ankle = [hip[0] - l[0], hip[1] - l[1]];
      } else ankle = mix(ankle1, rest, ease((t - landed) / 60, 'swing'));
      toe = add(ankle, [Math.cos(rad(foot(t))), Math.sin(rad(foot(t)))], FOOT);
    }
    const l = trunk(t), shoulder = add(hip, [Math.sin(rad(l)), Math.cos(rad(l))], TORSO), a = arm(t) - l, bent = a + 14;
    const elbow = add(shoulder, [Math.sin(rad(a)), -Math.cos(rad(a))], UPPER);
    return { ankle, toe, hip, shoulder, elbow, knee: corner(ankle, hip, SHIN, THIGH, -1), wrist: add(elbow, [Math.sin(rad(bent)), -Math.cos(rad(bent))], FORE), head: -5 - l * 0.4, sway: 0 };
  };
  const heel = heelOf(at(landed));
  return { at, endX: rest[0], truth: { ...p, start: from, bottom, takeoff, landed, end, distanceCm: (heel[0] - toe0[0]) * 100, takeoffAngle: Math.atan2(vy, p.speed) / rad(1) } };
}

export const shift = (p: Pose, dx: number): Pose => ({
  ...p, ankle: add(p.ankle, [dx, 0]), knee: add(p.knee, [dx, 0]), hip: add(p.hip, [dx, 0]), shoulder: add(p.shoulder, [dx, 0]),
  elbow: add(p.elbow, [dx, 0]), wrist: add(p.wrist, [dx, 0]), toe: add(p.toe, [dx, 0]),
});

interface Piece { from: number; to: number; at(t: number): Pose }

/** A person on a timeline. Movements are added one after another, then read at any moment. */
export class Athlete {
  truths: Truth[] = [];
  jumps: JumpTruth[] = [];
  private pieces: Piece[] = [];
  private last: Pose;

  constructor(readonly exercise: Exercise, start: number, pose: Pose = KEY.stand) {
    this.last = pose;
    this.pieces.push({ from: start, to: start, at: () => pose });
  }

  get end(): number { return this.pieces[this.pieces.length - 1].to; }
  get top(): Pose { return this.exercise === 'pushup' ? pushup(TOP.pushup) : this.exercise === 'squat' ? squat(TOP.squat) : KEY.stand; }

  /** Moves to a pose, or stays when the pose is left out. */
  to(pose: Pose | null, ms: number, shape: Shape = 'smooth'): this {
    const from = this.end, a = this.last, b = pose ?? a;
    this.pieces.push({ from, to: from + ms, at: (t) => blend(a, b, ease((t - from) / ms, shape)) });
    this.last = b;
    return this;
  }

  /** Waits until this moment. Does nothing when the timeline is already past it. */
  until(t: number): this { return t > this.end ? this.to(null, t - this.end) : this; }

  intoPosition(): this {
    return this.exercise === 'pushup' ? this.to(KEY.crouch, 900).to(KEY.hands, 800).to(this.top, 900) : this.to(this.top, 500);
  }

  rep(plan: Partial<RepPlan> = {}): this {
    const p = { ...GOOD, ...plan }, ex: Rise = this.exercise === 'pushup' ? 'pushup' : 'squat', from = this.end;
    const bottom = from + p.downMs, rise = bottom + p.pauseMs, end = rise + p.upMs;
    const high = heightOf(ex, TOP[ex]), low = heightOf(ex, p.low), wobble = rad(360 * 3) / 1000;
    this.pieces.push({
      from, to: end, at: (t) => {
        const depth = t < rise ? ease((t - from) / p.downMs, p.shape) : 1 - ease((t - rise) / p.upMs, p.shape);
        const angle = angleFor(ex, high + (low - high) * depth);
        const pose = ex === 'pushup' ? pushup(angle, 5 + (p.line - 5) * depth) : squat(angle);
        const soft = Math.min(1, (t - from) / 300, (end - t) / 300);
        return { ...pose, head: pose.head + p.tilt * depth, sway: ((p.shake * G * Math.PI) / 2 / (wobble * 1000) ** 2) * Math.sin(wobble * (t - from)) * Math.max(0, soft) };
      },
    });
    this.truths.push({ ...p, start: from, bottom, end });
    this.last = this.top;
    return p.topMs ? this.to(null, p.topMs) : this;
  }

  jump(plan: Partial<JumpPlan> = {}): this {
    const kind = this.exercise === 'broadjump' ? 'broadjump' : 'highjump', from = this.end;
    const j = jumpPiece({ ...GOOD_JUMP[kind], ...plan }, this.last.ankle[0], from);
    this.pieces.push({ from, to: j.truth.end, at: j.at });
    this.jumps.push(j.truth);
    this.last = shift(KEY.stand, j.endX - KEY.stand.ankle[0]);
    return this;
  }

  /** Walks this far, in metres. Minus is backwards. */
  walk(metres: number, ms = Math.abs(metres) * 900): this {
    const from = this.end, a = this.last, steps = Math.max(1, Math.round(ms / 1050));
    this.pieces.push({
      from, to: from + ms, at: (t) => {
        const u = (t - from) / ms, f = 2 * Math.PI * steps * u, base = shift(a, metres * u), soft = Math.min(1, u * 6, (1 - u) * 6);
        const thigh = 24 * Math.sin(f) * soft, bend = 6 + 52 * Math.max(0, Math.cos(f)) ** 2 * soft;
        const hip = add(base.hip, [0, -0.02 * soft + 0.02 * Math.cos(2 * f) * soft]);
        const knee = add(hip, [Math.sin(rad(thigh)), -Math.cos(rad(thigh))], THIGH), ankle = add(knee, [Math.sin(rad(thigh - bend)), -Math.cos(rad(thigh - bend))], SHIN);
        const turn = rad(thigh - bend) + FLAT_FOOT;
        return { ...base, hip, knee, ankle, toe: add(ankle, [Math.cos(turn), Math.sin(turn)], FOOT) };
      },
    });
    this.last = shift(a, metres);
    return this;
  }

  /** Bends down as if to pick something up, and stands up again. */
  bendDown(ms = 1800): this {
    const x = this.last.ankle[0] - KEY.stand.ankle[0], low: Pose = { ...shift(squat(95), x), head: -50 };
    return this.to({ ...low, shoulder: add(low.hip, [0.45, 0.12]), elbow: add(low.hip, [0.5, -0.12]), wrist: add(low.hip, [0.52, -0.36]) }, ms / 2).to(shift(KEY.stand, x), ms / 2);
  }

  /** Lifts the far hand and puts it back, then the same with a small shift of weight. No rep. */
  adjustHands(): this {
    const top = this.top;
    const lift: Pose = { ...top, farHand: 1, shoulder: add(top.shoulder, [0.03, -0.015]) };
    return this.to(lift, 450).to(top, 450).to({ ...top, shoulder: add(top.shoulder, [-0.04, -0.01]), hip: add(top.hip, [-0.02, 0.05]) }, 600).to(top, 600);
  }

  pose(t: number): Pose {
    let i = this.pieces.length - 1;
    while (i > 0 && this.pieces[i].from > t) i--;
    const p = this.pieces[i], raw = p.at(Math.min(Math.max(t, p.from), p.to));
    // Nobody is a statue: breathing moves the chest a few millimetres.
    const breath = 0.003 * Math.sin((t / 3400) * 2 * Math.PI);
    return { ...raw, shoulder: add(raw.shoulder, [0, breath]) };
  }

  /** Forgets old movements, so a long practice game stays small. */
  forget(before: number) { while (this.pieces.length > 1 && this.pieces[1].from < before) this.pieces.shift(); }

  body(t: number): BodyEvent { return { frame: frameOf(this.pose(t), t), confidence: 0.95, seen: SIDE_ON }; }

  /** The packet an AirPod worn at this place would send now, as the Mac bridge and the phone write it. */
  airpods(t: number, place: Place = 'ears'): AirPodsEvent { return { json: JSON.stringify(this.packet(t, place)) }; }

  packet(t: number, place: Place = 'ears') {
    const h = 5, where = (at: number) => { const p = this.pose(at), w = WORN[place](p); return { c: [w.at[0], w.at[1], p.sway], turn: w.turn }; };
    const [a, b, c] = [where(t - h), where(t), where(t + h)];
    const acc = b.c.map((v, i) => -(a.c[i] - 2 * v + c.c[i]) / (h / 1000) ** 2 / G);
    // Apple reports the opposite of the real movement here, see web/src/head.ts.
    const cos = Math.cos(b.turn), sin = Math.sin(b.turn), v = (x: number, y: number, z: number) => MOUNT[place]({ x, y, z });
    return {
      type: 'motion', timestamp: t / 1000, connected: true, sensorLocation: 'right', hz: 50,
      rotationRate: v((c.turn - a.turn) / ((2 * h) / 1000), 0, 0),
      // Head axes: x out of the right ear, y out of the nose, z out of the crown.
      userAcceleration: v(acc[2], acc[0] * cos + acc[1] * sin, -acc[0] * sin + acc[1] * cos),
      gravity: v(0, -sin, -cos),
    };
  }
}

type V3 = { x: number; y: number; z: number };
const between = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0]);
/** Where on the body an AirPod is, and how that part of the body is turned. */
const WORN: Record<Place, (p: Pose) => { at: P; turn: number }> = {
  ears: (p) => ({ at: headCentre(p), turn: rad(p.head) }),
  waist: (p) => ({ at: add(mix(p.hip, p.shoulder, 0.16), [0, 0]), turn: between(p.hip, p.shoulder) - Math.PI / 2 }),
  ankle: (p) => ({ at: mix(p.ankle, p.knee, 0.08), turn: between(p.ankle, p.knee) - Math.PI / 2 }),
  wrist: (p) => ({ at: p.wrist, turn: between(p.elbow, p.wrist) }),
  pocket: (p) => ({ at: mix(p.hip, p.knee, 0.3), turn: between(p.knee, p.hip) - Math.PI / 2 }),
};
/** In a pocket or a sock the AirPod points anywhere. Only the ears have a known direction. */
const tip = (yaw: number, roll: number) => (v: V3): V3 => {
  const [c, s, d, e] = [Math.cos(yaw), Math.sin(yaw), Math.cos(roll), Math.sin(roll)], x = c * v.x - s * v.y, y = s * v.x + c * v.y;
  return { x, y: d * y - e * v.z, z: e * y + d * v.z };
};
const MOUNT: Record<Place, (v: V3) => V3> = { ears: (v) => v, waist: tip(0.7, 1.9), ankle: tip(-1.2, 0.6), wrist: tip(2.4, -0.8), pocket: tip(-0.4, 2.7) };

/** The joints a phone at the side really sees. The far arm and leg are hidden. */
export const SIDE_ON = [0, 2, 5, 7, 8, J.leftShoulder, J.rightShoulder, J.rightElbow, J.rightWrist, J.leftHip, J.rightHip, J.rightKnee, J.rightAnkle];

function headCentre(p: Pose): P {
  const up = Math.atan2(p.shoulder[1] - p.hip[1], p.shoulder[0] - p.hip[0]);
  return add(p.shoulder, [Math.cos(up), Math.sin(up)], 0.24);
}

/** The heel sits behind and under the ankle and turns with the foot. */
export function heelOf(p: Pose): P {
  const a = Math.atan2(p.toe[1] - p.ankle[1], p.toe[0] - p.ankle[0]) - FLAT_FOOT + Math.atan2(-0.07, -BEHIND);
  return add(p.ankle, [Math.cos(a), Math.sin(a)], Math.hypot(BEHIND, 0.07));
}

export function frameOf(p: Pose, t: number): PoseFrame {
  const joints = new Array<number>(99).fill(0);
  const put = (i: number, at: P, z: number) => { joints[i * 3] = at[0]; joints[i * 3 + 1] = at[1]; joints[i * 3 + 2] = z + p.sway; };
  const f = rad(p.head), c = headCentre(p);
  const face = (forward: number, up: number): P => [c[0] + forward * Math.cos(f) - up * Math.sin(f), c[1] + forward * Math.sin(f) + up * Math.cos(f)];
  put(J.nose, face(0.11, -0.01), 0);
  for (const s of [-1, 1]) {
    // Facing right, the right side is the one near the camera.
    const o = s === 1 ? 1 : 0;
    for (const k of [0, 1, 2]) put(s === 1 ? 4 + k : 1 + k, face(0.09, 0.03), s * (0.015 + 0.015 * k));
    put(7 + o, face(0, 0), s * 0.075);
    put(9 + o, face(0.095, -0.05), s * 0.025);
    const lift = s === -1 ? p.farHand ?? 0 : 0;
    const wrist = add(p.wrist, [0.05, 0.13], lift), elbow = add(p.elbow, [-0.03, 0.05], lift);
    const along = Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]);
    // On the floor the hand lies flat and points ahead, otherwise it follows the forearm.
    const flat = Math.max(0, Math.min(1, (0.12 - wrist[1]) / 0.05)), hand = along * (1 - flat);
    const finger = (len: number, off: number): P => add(wrist, [Math.cos(hand + off), Math.sin(hand + off)], len);
    put(11 + o, p.shoulder, s * 0.18); put(13 + o, elbow, s * 0.2); put(15 + o, wrist, s * 0.2);
    put(17 + o, finger(0.08, 0), s * 0.23); put(19 + o, finger(0.1, 0), s * 0.19); put(21 + o, finger(0.06, 0), s * 0.16);
    put(23 + o, p.hip, s * 0.11); put(25 + o, p.knee, s * 0.12); put(27 + o, p.ankle, s * 0.12);
    put(29 + o, heelOf(p), s * 0.12); put(31 + o, p.toe, s * 0.13);
  }
  return { t, joints, footHeight: 0 };
}
