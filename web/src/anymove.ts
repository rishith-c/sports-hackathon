import { findContact } from './jump';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/**
 * "Do anything": cuts each single movement out of the live frames by itself, measures it, and gives it a first name by plain rules.
 * No model. Lengths are compared with the player's own body, so it works without a typed height. Only centimetres need one.
 */

export const NAMES = ['jump', 'turn', 'kick', 'flying kick', 'spin kick', 'punch', 'squat', 'lunge', 'push-up', 'step', 'wave', 'something new'] as const;
export type MoveName = (typeof NAMES)[number];
export type Level = 'floor' | 'knee' | 'hip' | 'shoulder' | 'head';
/** One measured value, and what it is based on. The whole is null when the joints for it were not seen. */
export interface Value<T = number> { value: T; from: string }
type Maybe<T = number> = Value<T> | null;

export interface Measured {
  /** Degrees the body turned from start to end. More than 360 is more than one whole turn. */
  turn: Maybe<{ degrees: number; to: Side }>;
  airMs: Maybe;
  heightCm: Maybe;
  /** How far the hips went along the floor, from start to end. Never for a jump: with one camera and a body in full flight it came out up to 50 cm apart. */
  travelCm: Maybe;
  highestFoot: Maybe<{ level: Level; side: Side }>;
  highestHand: Maybe<{ level: Level; side: Side }>;
  /** Metres a second. */
  fastestFoot: Maybe<{ speed: number; side: Side }>;
  fastestHand: Maybe<{ speed: number; side: Side }>;
  /** Knee angle at the lowest point. 180 is straight. */
  deepestKnee: Maybe;
  handsOnFloorMs: Maybe;
  oneLegMs: Maybe<{ ms: number; side: Side }>;
}

export interface AnyMove {
  n: number;
  start: number;
  end: number;
  /** The moment that shows it best, for the pictures. */
  peak: number;
  name: MoveName;
  /** The leg or arm that did it. */
  side: Side | null;
  measured: Measured;
  frames: PoseFrame[];
  /** The camera lost the body before the movement was over. */
  lost?: boolean;
}

type V = [number, number, number];
const DEG = 180 / Math.PI, SIDES: Side[] = ['left', 'right'], LEVELS: Level[] = ['floor', 'knee', 'hip', 'shoulder', 'head'];
/** Shoulder to ankle as a share of the height (Winter's tables). */
const CHAIN = 0.779;
/** How long the sight line of a laptop or phone camera is, in picture heights. Only for walking to and from the camera. */
const LENS = 1.3;
/** The tracker shows a take-off this much late. The same correction as in jump.ts. */
const LATE_MS = 27;
/** Whoever holds still in a squat, a lunge or on one leg is not done yet, so there it takes longer. */
const LONGEST = 6000, CALM_MS = 220, HELD_MS = 1300;

const at = (f: PoseFrame, i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const half = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const len = (v: V) => Math.hypot(...v);
const middle = (v: number[], q = 0.5) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))] : NaN);
const angle = (a: V, m: V, b: V) => { const p = sub(a, m), q = sub(b, m), n = len(p) * len(q); return n < 1e-9 ? 180 : Math.acos(Math.max(-1, Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / n))) * DEG; };
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const seen = (f: PoseFrame, i: number, enough = 0.45) => !f.picture || f.picture[i * 3 + 2] >= enough;
const ends = (s: Side) => (s === 'left' ? { ...sideJoints(s), toe: J.leftFoot, heel: J.leftHeel } : { ...sideJoints(s), toe: J.rightFoot, heel: J.rightHeel });
const L = ends('left'), R = ends('right'), of = { left: L, right: R };
const BODY = Object.values(J);
const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');

/** The whole body is in the picture: shoulders, hips and at least one leg down to the foot. Half a body gives a wrong name. */
export function wholeBody(f: PoseFrame): boolean {
  const p = f.picture;
  if (!p) return true;
  const inside = (i: number) => p[i * 3 + 2] >= 0.5 && p[i * 3 + 1] > -0.02 && p[i * 3 + 1] < 1.02;
  if (![L.shoulder, R.shoulder, L.hip, R.hip].every(inside) || p[J.nose * 3 + 1] < -0.02) return false;
  if (Math.max(p[L.knee * 3 + 1], p[R.knee * 3 + 1]) > 1.02) return false;
  // Someone right in front of the lens fills the picture, and then the tracker makes up the rest.
  const ys = BODY.map((i) => p[i * 3 + 1]);
  return Math.max(...ys) - Math.min(...ys) < 0.98 && [L, R].some((s) => inside(s.knee) && inside(s.ankle));
}

/** One frame, read once. */
interface Look {
  t: number; f: PoseFrame; hip: V; chest: V;
  foot: Record<Side, V>; hand: Record<Side, V>;
  /** Which way the body faces, unwound, in degrees. Up is a turn to the player's left. */
  yaw: number;
  /** The player's height in the metres of the tracker. */
  tall: number;
  /** Where the body stands on the floor, in the metres of the tracker: sideways, and away from the camera. */
  place: [number, number];
  /** How busy the body is. 1 is where a movement begins. */
  busy: number;
}

function facing(f: PoseFrame): number {
  const s = sub(at(f, L.shoulder), at(f, R.shoulder)), h = sub(at(f, L.hip), at(f, R.hip));
  return Math.atan2(-(s[2] + h[2]), s[0] + h[0]) * DEG;
}

function read(f: PoseFrame, before: Look | undefined): Look {
  const hip = half(at(f, L.hip), at(f, R.hip)), chest = half(at(f, L.shoulder), at(f, R.shoulder));
  const leg = (s: typeof L) => len(sub(at(f, s.hip), at(f, s.knee))) + len(sub(at(f, s.knee), at(f, s.ankle)));
  const tall = (len(sub(chest, hip)) + Math.max(leg(L), leg(R))) / CHAIN;
  let yaw = facing(f);
  if (before) {
    // Nobody turns half round in one picture: that is the tracker taking left for right, so the other way round is right.
    let by = wrap(yaw - before.yaw);
    if (Math.abs(by) > 110 && f.t - before.t < 150) by = wrap(by + 180);
    yaw = before.yaw + by;
  }
  let place: [number, number] = [hip[0], hip[2]];
  if (f.picture) {
    const p = f.picture, pic = (i: number) => [p[i * 3], p[i * 3 + 1]], bones = [[L.shoulder, L.hip], [R.shoulder, R.hip], [L.hip, L.knee], [R.hip, R.knee], [L.knee, L.ankle], [R.knee, R.ankle]];
    let inPicture = 0, inMetres = 0;
    for (const [a, b] of bones) { inPicture += Math.hypot(pic(a)[0] - pic(b)[0], pic(a)[1] - pic(b)[1]); inMetres += Math.hypot(...sub(at(f, a), at(f, b)).slice(0, 2)); }
    const size = inPicture / Math.max(0.1, inMetres);
    // Which middle of the picture is meant does not matter as long as the player keeps his distance: only changes count.
    place = [((pic(L.hip)[0] + pic(R.hip)[0]) / 2 - 0.89) / Math.max(0.05, size), LENS / Math.max(0.05, size)];
  }
  return { t: f.t, f, hip, chest, yaw, tall, place, busy: 0, foot: { left: at(f, L.ankle), right: at(f, R.ankle) }, hand: { left: at(f, L.wrist), right: at(f, R.wrist) } };
}

/** The middle of a few frames, so that one trembling joint is not a movement. */
const mean = (some: Look[], of: (l: Look) => V): V => some.reduce<V>((s, l) => { const v = of(l); return [s[0] + v[0] / some.length, s[1] + v[1] / some.length, s[2] + v[2] / some.length]; }, [0, 0, 0]);

/** How busy the body was over the last tenth of a second, against what counts as moving for each part. */
function busy(all: Look[]): number {
  const now = all[all.length - 1], a = all.filter((l) => l.t <= now.t - 95 && l.t > now.t - 190), b = all.filter((l) => l.t > now.t - 60);
  if (!a.length) return 0;
  const dt = (mean(b, (l) => [l.t, 0, 0])[0] - mean(a, (l) => [l.t, 0, 0])[0]) / 1000, m = now.tall / 1.7;
  const speed = (of: (l: Look) => V) => len(sub(mean(b, of), mean(a, of))) / dt / m;
  let most = speed((l) => l.hip) / 0.38;
  most = Math.max(most, speed((l) => l.chest) / 0.5, Math.abs(mean(b, (l) => [l.yaw, 0, 0])[0] - mean(a, (l) => [l.yaw, 0, 0])[0]) / dt / 75);
  for (const s of SIDES) {
    if (seen(now.f, of[s].ankle)) most = Math.max(most, speed((l) => l.foot[s]) / 0.7);
    if (seen(now.f, of[s].wrist)) most = Math.max(most, speed((l) => l.hand[s]) / 0.95);
  }
  return most;
}

/** Standing upright with both feet down. */
function upright(l: Look): boolean {
  const h = l.tall, low = Math.min(l.foot.left[1], l.foot.right[1]);
  return l.hip[1] - low > 0.4 * h && Math.abs(l.foot.left[1] - l.foot.right[1]) < 0.06 * h && l.chest[1] - l.hip[1] > 0.2 * h && l.f.footHeight < 0.05 * h;
}

/** Off the floor with everything, as the frames show it. Null when it is a step, or a stretch. */
function flight(all: Look[]): { takeoff: number; land: number } | null {
  const h = middle(all.map((l) => l.tall));
  const runs: { from: number; to: number }[] = [];
  let from = -1;
  for (let i = 0; i <= all.length; i++) {
    const up = i < all.length && all[i].f.footHeight > 0.02 * h;
    if (up && from < 0) from = i;
    if (!up && from >= 0) {
      const run = all.slice(from, i), top = Math.max(...run.map((l) => l.f.footHeight));
      if (i < all.length && from > 0 && top > 0.055 * h && all[i].t - all[from - 1].t > 200 && all[i].t - all[from].t < 1300) runs.push({ from, to: i });
      from = -1;
    }
  }
  // The longest first: a shorter one is often a step, seen before the tracker knew the floor.
  for (const r of runs.sort((x, y) => y.to - y.from - x.to + x.from)) { const c = falling(all, r, h); if (c) return c; }
  return null;
}

/** Whether the body really fell freely while the feet were up, and the exact moments. */
function falling(all: Look[], best: { from: number; to: number }, h: number): { takeoff: number; land: number } | null {
  const a = all[best.from].t, b = all[best.to].t, near = all.filter((l) => l.t > a - 900 && l.t < b + 700), c = findContact(near.map((l) => l.f));
  if (c && c.land > a && c.takeoff < b && c.land - c.takeoff > 260) return c;
  // The feet did something else than fall, as in a kick. Then the hips must show the free fall.
  const run = all.slice(best.from, best.to), g = fall(run.map((l) => l.t / 1000), run.map((l) => (l.hip[1] * 1.7) / h));
  return g !== null && g > 4.5 && g < 17 && run.length > 4 ? { takeoff: (a + all[best.from - 1].t) / 2, land: (b + all[best.to - 1].t) / 2 } : null;
}

/** How fast a path speeds up downwards, in metres per second squared. */
function fall(ts: number[], ys: number[]): number | null {
  const n = ts.length, m = ts.reduce((a, b) => a + b, 0) / n, s = [0, 0, 0, 0, 0], r = [0, 0, 0];
  ts.forEach((t, i) => { for (let p = 0; p < 5; p++) s[p] += (t - m) ** p; for (let p = 0; p < 3; p++) r[p] += ys[i] * (t - m) ** p; });
  const [A, B, C, D, E] = s, det = A * (C * E - D * D) - B * (B * E - C * D) + C * (B * D - C * C);
  return Math.abs(det) < 1e-12 ? null : (-2 * (A * (C * r[2] - D * r[1]) - B * (B * r[2] - C * r[1]) + r[0] * (B * D - C * C))) / det;
}

const levelOf = (l: Look, y: number, s: Side, foot: boolean): Level => {
  const h = l.tall, nose = l.f.joints[J.nose * 3 + 1], knee = l.f.joints[(foot ? of[other(s)] : of[s]).knee * 3 + 1];
  return y > nose - 0.04 * h ? 'head' : y > l.chest[1] - 0.05 * h ? 'shoulder' : y > l.hip[1] - 0.05 * h ? 'hip' : y > knee - 0.04 * h ? 'knee' : 'floor';
};

/** The longest stretch of time in which something held, in milliseconds. */
function longest(all: Look[], held: (l: Look) => boolean): number {
  let best = 0, from: number | null = null;
  for (const l of all) { if (held(l)) { from ??= l.t; best = Math.max(best, l.t - from); } else from = null; }
  return best;
}

const words = { turn: 'the way the shoulders and hips face, followed from picture to picture', air: 'both feet off the floor', high: 'the time in the air', far: 'the hips in the picture, with your height as the ruler', foot: 'the ankle against your own knee, hip and head', hand: 'the wrist against your own knee, hip and head', speed: 'the joint over a tenth of a second', knee: 'hip, knee and ankle', floor: 'both wrists at the floor', leg: 'one ankle clearly above the other' };

/** Measures one piece and names it. Null when nothing happened that is worth a name. */
function judge(all: Look[], heightCm: number | null, contact = flight(all)): Omit<AnyMove, 'n'> | null {
  if (all.length < 5) return null;
  const first = all[0], last = all[all.length - 1], h = middle(all.map((l) => l.tall), 0.7), real = heightCm ? heightCm / 100 / h : null, ms = last.t - first.t;
  // After a landing people walk off, and that is no longer the jump.
  const stop = contact ? Math.min(last.t, contact.land + 350) : last.t, head = all.filter((l) => l.t < first.t + 120), tail = all.filter((l) => l.t > stop - 120 && l.t <= stop), get = (some: Look[], f: (l: Look) => number) => middle(some.map(f));
  const air = contact ? { takeoff: contact.takeoff - LATE_MS, land: contact.land } : null, inAir = contact ? all.filter((l) => l.t >= contact.takeoff && l.t <= contact.land) : [];
  const shown = (i: number, some = all) => some.filter((l) => seen(l.f, i)).length >= some.length * 0.6;

  // Turning. The furthest from the start counts too: a kick turns the hips and brings them back.
  const yaw0 = get(head, (l) => l.yaw), turned = get(tail, (l) => l.yaw) - yaw0, furthest = all.reduce((m, l) => (Math.abs(l.yaw - yaw0) > Math.abs(m) ? l.yaw - yaw0 : m), 0);
  // Nobody knows how far he turned while he was gone, or while he filled the picture.
  const tallIn = (l: Look) => { const p = l.f.picture; if (!p) return 0; const ys = BODY.map((i) => p[i * 3 + 1]); return Math.max(...ys) - Math.min(...ys); };
  const followed = all.every((l, i) => (!i || l.t - all[i - 1].t < 140) && tallIn(l) < 0.92);
  const dx = get(tail, (l) => l.place[0]) - get(head, (l) => l.place[0]), dz = get(tail, (l) => l.place[1]) - get(head, (l) => l.place[1]), far = Math.hypot(dx, Math.abs(dz) > 0.25 * h ? dz : 0) / h;

  // Speeds over a tenth of a second, in body heights a second.
  const fast = (path: (l: Look) => V, joint: number) => {
    let v = 0, t = first.t;
    for (let i = 0, k = 0; i < all.length; i++) {
      while (all[i].t - all[k].t > 105) k++;
      if (all[i].t - all[k].t < 60 || !seen(all[i].f, joint) || !seen(all[k].f, joint)) continue;
      const now = len(sub(path(all[i]), path(all[k]))) / ((all[i].t - all[k].t) / 1000) / h;
      if (now > v) { v = now; t = all[i].t; }
    }
    return { v, t };
  };
  const feet = { left: fast((l) => l.foot.left, L.ankle), right: fast((l) => l.foot.right, R.ankle) }, hands = { left: fast((l) => sub(l.hand.left, l.hip), L.wrist), right: fast((l) => sub(l.hand.right, l.hip), R.wrist) };
  const quick = <T extends { v: number }>(o: Record<Side, T>): Side => (o.left.v >= o.right.v ? 'left' : 'right');

  // The best kick of each leg: a long leg with its foot far above the other one.
  let kick: { s: Side; l: Look; up: number; level: Level } | null = null;
  for (const l of all) for (const s of SIDES) {
    if (!seen(l.f, of[s].ankle) || !seen(l.f, of[s].knee)) continue;
    const j = of[s], hip = at(l.f, j.hip), foot = l.foot[s], up = (foot[1] - l.foot[other(s)][1]) / h, leg = len(sub(hip, at(l.f, j.knee))) + len(sub(at(l.f, j.knee), foot));
    if (up < 0.18 || len(sub(foot, hip)) < 0.78 * leg || Math.hypot(foot[0] - hip[0], foot[2] - hip[2]) < 0.13 * h) continue;
    if (!kick || up > kick.up) kick = { s, l, up, level: levelOf(l, foot[1], s, true) };
  }
  const kicked = kick && feet[kick.s].v > 0.95 ? kick : null, high = (l: Level) => LEVELS.indexOf(l);
  const flying = kick && air && inAir.some((l) => { const y = l.foot[kick!.s][1]; return y > l.hip[1] - 0.06 * h && y - l.foot[other(kick!.s)][1] > 0.1 * h; }) ? kick : null;

  // Down: knees, hips, hands on the floor.
  const down = all.filter((l) => l.f.footHeight < 0.03 * h), knee = (l: Look, s: Side) => (seen(l.f, of[s].ankle, 0.25) ? angle(at(l.f, of[s].hip), at(l.f, of[s].knee), l.foot[s]) : null);
  const height = (l: Look) => (l.hip[1] - Math.min(l.foot.left[1], l.foot.right[1])) / h, stand = Math.max(get(head, height), middle(all.map(height), 0.9));
  const low = down.reduce((m, l) => (height(l) < height(m) ? l : m), down[0] ?? first), sunk = stand - height(low), kneeOf = (s: Side) => { const some = all.filter((l) => Math.abs(l.t - low.t) < 60).flatMap((l) => knee(l, s) ?? []); return some.length ? middle(some) : null; };
  const knees = { left: kneeOf('left'), right: kneeOf('right') }, bends = SIDES.flatMap((s) => knees[s] ?? []), deepest = bends.length ? Math.min(...bends) : null;
  const apart = Math.hypot(low.foot.left[0] - low.foot.right[0], low.foot.left[2] - low.foot.right[2]) / h, back = Math.min(height(last), get(head, height)) > stand - sunk * 0.45;
  const onHands = (l: Look) => Math.max(l.hand.left[1], l.hand.right[1]) < 0.09 * h && l.chest[1] < 0.55 * h, handsMs = longest(all, onHands), flat = all.filter((l) => onHands(l) && Math.abs(l.chest[1] - l.hip[1]) < 0.22 * h && len(sub(l.chest, half(l.foot.left, l.foot.right))) > 0.62 * h);
  const dipped = flat.length > 5 ? Math.max(...flat.map((l) => l.chest[1])) - Math.min(...flat.map((l) => l.chest[1])) : 0;

  // Arms.
  const top = (path: (l: Look) => V, joint: number) => all.filter((l) => seen(l.f, joint)).reduce<Look | null>((m, l) => (!m || path(l)[1] > path(m)[1] ? l : m), null);
  const highest = (kind: 'foot' | 'hand') => {
    const found = SIDES.flatMap((s) => { const joint = kind === 'foot' ? of[s].ankle : of[s].wrist, l = shown(joint) ? top((x) => x[kind][s], joint) : null; return l ? [{ side: s, level: levelOf(l, l[kind][s][1], s, kind === 'foot'), y: l[kind][s][1] }] : []; });
    return found.sort((a, b) => high(b.level) - high(a.level) || b.y - a.y)[0] ?? null;
  };
  const elbow = (l: Look, s: Side) => angle(at(l.f, of[s].shoulder), at(l.f, of[s].elbow), l.hand[s]);
  let punch: { s: Side; t: number } | null = null, wave: { s: Side; t: number } | null = null;
  for (const s of SIDES) {
    if (!shown(of[s].wrist)) continue;
    const reach = (l: Look) => Math.hypot(l.hand[s][0] - l.chest[0], l.hand[s][2] - l.chest[2]) / h, out = all.reduce((m, l) => (reach(l) > reach(m) ? l : m)), was = all.filter((l) => l.t < out.t && l.t > out.t - 500);
    // Straight out from the shoulder, from a bent arm, at speed.
    if (was.length && hands[s].v > 1.5 && reach(out) > 0.25 && elbow(out, s) > 135 && Math.min(...was.map((l) => elbow(l, s))) < 110 && Math.abs(out.hand[s][1] - at(out.f, of[s].shoulder)[1]) < 0.16 * h && (!punch || hands[s].v > hands[punch.s].v)) punch = { s, t: out.t };
    // A raised hand that goes from side to side, wider than hands held up in a guard tremble.
    const raised = all.filter((l) => l.hand[s][1] > l.chest[1] - 0.04 * h && l.hand[s][1] > at(l.f, of[s].elbow)[1]);
    if (raised.length > 8) {
      const across = (l: Look): number => { const a = (l.yaw / DEG), e = sub(l.hand[s], at(l.f, of[s].elbow)); return e[0] * Math.cos(a) - e[2] * Math.sin(a); };
      let turns = 0, edge = across(raised[0]), way = 0;
      for (const l of raised) { const x = across(l); if (way >= 0 && x < edge - 0.075 * h) { turns += way ? 1 : 0; way = -1; edge = x; } else if (way <= 0 && x > edge + 0.075 * h) { turns += way ? 1 : 0; way = 1; edge = x; } else if ((way > 0 && x > edge) || (way < 0 && x < edge)) edge = x; }
      if (turns >= 2) wave = { s, t: raised[raised.length >> 1].t };
    }
  }

  // On one leg, and steps.
  const single = (s: Side) => longest(all, (l) => l.f.footHeight < 0.03 * h && l.foot[other(s)][1] - l.foot[s][1] > 0.07 * h && !(contact && l.t > contact.takeoff - 40 && l.t < contact.land + 40));
  const one = { left: { v: single('left') }, right: { v: single('right') } }, leg = quick(one);
  const lifted = SIDES.filter((s) => all.some((l) => l.foot[s][1] - l.foot[other(s)][1] > 0.045 * h)).length;
  const moved = SIDES.map((s) => Math.hypot(...[0, 2].map((k) => get(tail, (l) => l.foot[s][k]) - get(head, (l) => l.foot[s][k])))).sort((a, b) => a - b)[0] / h;

  let name: MoveName | null = null, side: Side | null = null, peak = (first.t + last.t) / 2;
  const call = (n: MoveName, s: Side | null, t: number) => { name = n; side = s; peak = t; };
  if (dipped > 0.07 * h) call('push-up', null, flat.reduce((m, l) => (l.chest[1] < m.chest[1] ? l : m)).t);
  else if (air && flying) call('flying kick', flying.s, flying.l.t);
  else if (air && !(kicked && high(kicked.level) >= 2)) call('jump', null, (air.takeoff + air.land) / 2);
  else if (kicked) call(Math.abs(furthest) > 215 ? 'spin kick' : 'kick', kicked.s, kicked.l.t);
  else if (wave && far < 0.4) call('wave', wave.s, wave.t);
  else if (sunk > 0.075 && deepest !== null && apart > 0.33 && deepest < 128 && back && far < 0.8) call('lunge', low.foot.left[0] * Math.sin(low.yaw / DEG) + low.foot.left[2] * Math.cos(low.yaw / DEG) > low.foot.right[0] * Math.sin(low.yaw / DEG) + low.foot.right[2] * Math.cos(low.yaw / DEG) ? 'left' : 'right', low.t);
  else if (sunk > 0.1 && deepest !== null && Math.max(...bends) < 130 && back && handsMs < 200 && far < 0.4) call('squat', null, low.t);
  else if (punch && far < 0.6) call('punch', punch.s, punch.t);
  else if (followed && ((Math.abs(turned) >= 55 && far < 0.5) || (Math.abs(turned) >= 140 && far < 1.5))) call('turn', turned > 0 ? 'left' : 'right', peak);
  else if ((far > 0.14 && lifted) || (lifted === 2 && moved > 0.05)) call('step', null, peak);
  else {
    // Something clear happened that no rule knows: a hand or foot went far, or the body went down or bent.
    const range = (path: (l: Look) => V, joint: number) => { const some = all.filter((l) => seen(l.f, joint)).map((l) => sub(path(l), l.hip)); return some.length < all.length * 0.6 ? 0 : Math.hypot(...[0, 1, 2].map((k) => middle(some.map((v) => v[k]), 0.95) - middle(some.map((v) => v[k]), 0.05))) / h; };
    const arms = Math.max(range((l) => l.hand.left, L.wrist), range((l) => l.hand.right, R.wrist)), legs = Math.max(range((l) => l.foot.left, L.ankle), range((l) => l.foot.right, R.ankle));
    if (ms > 250 && (arms > 0.35 || legs > 0.18 || sunk > 0.12 || range((l) => l.chest, L.shoulder) > 0.2)) call('something new', null, peak);
  }
  // Only getting up again is the end of what was before.
  if (!name || (name === 'something new' && get(head, height) < stand - 0.1 && height(last) > stand - 0.05)) return null;

  const T = air ? air.land - air.takeoff : 0, foot = highest('foot'), hand = highest('hand'), scale = real ?? 1;
  const speed = (o: typeof feet, joint: (s: Side) => number): Measured['fastestFoot'] => { const s = quick(o); return heightCm && shown(joint(s)) && o[s].v > 0.3 ? { value: { speed: Math.round(o[s].v * h * scale * 10) / 10, side: s }, from: words.speed } : null; };
  return {
    start: first.t, end: last.t, peak, name, side, frames: all.map((l) => l.f),
    measured: {
      turn: followed && Math.abs(turned) >= 25 ? { value: { degrees: Math.round(Math.abs(turned) / 5) * 5, to: turned > 0 ? 'left' : 'right' }, from: words.turn } : null,
      airMs: air ? { value: Math.round(T), from: words.air } : null,
      heightCm: air ? { value: Math.round((9.81 * (T / 1000) ** 2 * 100) / 8), from: words.high } : null,
      travelCm: heightCm && far > 0.1 && !contact ? { value: Math.round((far * heightCm) / 5) * 5, from: words.far } : null,
      highestFoot: foot && { value: { level: foot.level, side: foot.side }, from: words.foot },
      highestHand: hand && { value: { level: hand.level, side: hand.side }, from: words.hand },
      fastestFoot: speed(feet, (s) => of[s].ankle), fastestHand: speed(hands, (s) => of[s].wrist),
      deepestKnee: deepest !== null && sunk > 0.04 ? { value: Math.round(deepest), from: words.knee } : null,
      handsOnFloorMs: shown(L.wrist) && shown(R.wrist) ? (handsMs > 150 ? { value: Math.round(handsMs), from: words.floor } : null) : null,
      oneLegMs: one[leg].v > 250 ? { value: { ms: Math.round(one[leg].v), side: leg }, from: words.leg } : null,
    },
  };
}

/** For a piece that is cut out already. */
export function nameMove(frames: PoseFrame[], heightCm: number | null = null): Omit<AnyMove, 'n'> | null {
  const all: Look[] = [];
  for (const f of frames) if (wholeBody(f)) all.push(read(f, all.at(-1)));
  return judge(all, heightCm);
}

/** Watches the live frames. One call per frame. A movement comes back once, right after it ends. */
export class AnyWatcher {
  /** What the camera has of the player: nobody, only a part, standing still, or moving. */
  state: 'nobody' | 'part' | 'still' | 'moving' = 'nobody';
  heightCm: number | null = null;
  /** The name as soon as it is clear: at the landing, or when the foot or the body is back. The numbers come with the movement itself. */
  early: { name: MoveName; side: Side | null } | null = null;
  /** The last frame's own cost, in milliseconds. */
  tookMs = 0;
  private all: Look[] = [];
  private from = -1;
  private calm: number | null = null;
  private n = 0;
  /** Where the last piece ended. Nothing before it is used twice. */
  private cut = -Infinity;
  /** When a big movement of this piece was over: a landing, or a foot that came back down. */
  private over: { t: number; what: 'air' | 'kick' | 'low' } | null = null;
  private up: number | null = null; private kicking = false; private lowest = 0;

  push(f: PoseFrame | null, t = f?.t ?? 0): AnyMove[] {
    const began = performance.now(), out = this.step(f, t);
    this.tookMs = performance.now() - began;
    return out;
  }
  reset() { this.all = []; this.clear(-1); this.cut = -Infinity; this.state = 'nobody'; }

  private clear(from: number) { this.from = from; this.calm = null; this.over = null; this.up = null; this.kicking = false; this.lowest = 0; this.early = null; }

  private step(f: PoseFrame | null, t: number): AnyMove[] {
    const { all } = this, last = all.at(-1);
    if (f && last && f.t <= last.t) return [];
    // A body that was gone for a moment is not followed across the gap.
    const gone = last && t - last.t > 260, out = gone && this.from >= 0 ? this.finish(last.t).map((m) => ({ ...m, lost: true })) : [];
    if (gone) { this.all = []; this.clear(-1); }
    if (!f || !wholeBody(f)) { this.state = f ? 'part' : gone || !last ? 'nobody' : this.state; return out; }
    const l = read(f, this.all.at(-1));
    this.all.push(l);
    l.busy = busy(this.all);
    while (this.from < 0 && this.all.length > 1 && this.all[0].t < l.t - 1500) this.all.shift();
    if (this.from < 0) {
      this.state = 'still';
      const three = this.all.slice(-2);
      if (three.length < 2 || three.some((x) => x.busy < 1)) return out;
      // It began a little before it was clear.
      let i = this.all.length - 2;
      while (i > 0 && this.all[i].busy > 0.4 && l.t - this.all[i].t < 450) i--;
      this.clear(Math.max(this.cut, this.all[Math.max(0, i - 2)].t));
    }
    this.state = 'moving';
    const had = this.over;
    this.watch(l);
    if (this.over && this.over !== had) { const m = this.pieces(l.t).at(-1); this.early = m ? { name: m.name, side: m.side } : null; }
    this.calm = l.busy < 0.85 ? this.calm ?? l.t : null;
    const o = this.over, long = l.t - this.from;
    const done = (this.calm !== null && l.t - this.calm >= (upright(l) ? CALM_MS : HELD_MS) && !this.up)
      // After a landing or a kick the body only has to be back up. People walk off at once.
      || (o && this.up === null && l.t - o.t > (o.what === 'air' ? 450 : 260) && (upright(l) || l.t - o.t > (o.what === 'air' ? 1100 : 600))) || long >= LONGEST;
    return done ? [...out, ...this.finish(l.t)] : out;
  }

  /** Notes the moment a jump, a kick or a dip is over. */
  private watch(l: Look) {
    const h = l.tall, high = l.f.footHeight > (this.up === null ? 0.05 : 0.02) * h, feet = Math.abs(l.foot.left[1] - l.foot.right[1]) / h, height = (l.hip[1] - Math.min(l.foot.left[1], l.foot.right[1])) / h;
    if (high) this.up ??= l.t;
    else if (this.up !== null) { if (l.t - this.up > 170 && flight(this.all.filter((x) => x.t >= l.t - 2000))) this.over = { t: l.t, what: 'air' }; this.up = null; }
    if (feet > 0.2) { this.kicking = true; if (this.over?.what !== 'air') this.over = null; } else if (this.kicking && feet < 0.07 && !high) { this.kicking = false; this.over ??= { t: l.t, what: 'kick' }; }
    // The way up out of a dip may be a take-off, so a dip is only over once the body stays up and calms down.
    const settled = upright(l) && height > 0.42 && l.busy < 1.7;
    if (height < 0.36) this.lowest = l.t;
    if (this.over?.what === 'low' ? !settled : this.up !== null && this.over?.what === 'kick') this.over = null;
    if (this.lowest && settled && !this.over) this.over = { t: l.t, what: 'low' };
  }

  private pieces(t: number): Omit<AnyMove, 'n'>[] {
    const piece = this.all.filter((l) => l.t >= this.from && l.t <= t), out: Omit<AnyMove, 'n'>[] = [];
    // Whoever walks up and jumps did two things: the piece is cut where he last stood upright before he went down for it.
    const contact = flight(piece);
    let start = piece[0]?.t ?? t;
    if (contact) { const down = (l: Look) => l.hip[1] - Math.min(l.foot.left[1], l.foot.right[1]), dip = piece.filter((l) => l.t < contact.takeoff && l.t > contact.takeoff - 900).reduce<Look | null>((m, l) => (!m || down(l) < down(m) ? l : m), null)?.t ?? contact.takeoff, before = piece.filter((l) => l.t < Math.min(dip, contact.takeoff - 150) && l.t > contact.takeoff - 1600 && upright(l)), calmest = before.reduce<Look | null>((m, l) => (!m || l.busy < m.busy ? l : m), null); if (calmest) start = calmest.t; else start = Math.max(start, contact.takeoff - 1600); }
    const add = (some: Look[], c?: ReturnType<typeof flight>) => { const m = judge(some, this.heightCm, c); if (m) out.push(m); };
    if (start - (piece[0]?.t ?? t) > 500) add(piece.filter((l) => l.t <= start), null);
    add(piece.filter((l) => l.t >= start), contact);
    return out;
  }

  private finish(t: number): AnyMove[] {
    const out = this.pieces(t).map((m) => ({ ...m, n: ++this.n }));
    // The end of this one is the beginning of the next.
    this.all = this.all.filter((l) => l.t > t - 400);
    this.clear(-1);
    this.cut = t;
    this.state = 'still';
    return out;
  }
}
