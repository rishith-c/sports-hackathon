import type { JumpClip, Place, Rep } from './contract';
import type { AirSample } from './head';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/**
 * From tracked frames and AirPod readings to one measured jump. Plain TypeScript: the phone and the web app both use it.
 * Everything is measured on one side of the body, the one the camera sees, and a value nobody measured stays null.
 */

const G = 9.81, DEG = 180 / Math.PI;

/**
 * How far a player should be turned away from straight side on for a broad jump, in degrees. Up to here the advice to turn stays
 * away. Frames without picture points are only measured up to here: made-up jumps come out 8 cm short at 15 degrees and 33 cm at 30.
 */
export const SIDE_ON = 20;
/** Shorter than this in the air is a hop or a step, not a jump. 240 ms is 7 cm. */
const MIN_FLIGHT = 240, MAX_FLIGHT = 1100;
/** The ankle is already this high when the toes leave the floor, and still this high when they touch it again. */
const TOES_LIFT = 0.075;
/** Parts of the body as a share of its height (Drillis and Contini, from Winter's tables): foot in front of the ankle, foot behind it. */
const TOE_AHEAD = 0.111, HEEL_BEHIND = 0.041;

type V = [number, number, number];
type Part = 'ear' | 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'heel' | 'toe';

/** When the feet left the floor and touched it again, and how far off each of the two can be. */
export interface Contact { takeoff: number; land: number; offMs: number }

export interface JumpInput {
  exercise: JumpClip['exercise'];
  n: number;
  /** From before the dip until after the landing, on one clock in milliseconds. Uneven spacing is fine. */
  frames: PoseFrame[];
  /** Joints the tracker really saw, one list per frame. Leave it out when it saw all of them. */
  seen?: number[][];
  side?: Side | null;
  /** 0 means towards or away from the camera. Knees and arms cannot be measured from there, so they stay null. */
  facing?: 1 | -1 | 0;
  /** Degrees away from straight side on. Only used for frames without picture points. */
  turned?: number;
  /** From a fast film. When it is missing it is worked out from the frames, with a bigger error. */
  contact?: Contact | null;
  /** How much later than `contact` the frames show the take-off, in milliseconds. The body is read at the moment the frames show. */
  late?: number;
  /** Readings on the same clock as the frames. */
  air?: AirSample[];
  place?: Place;
  bodyHeightCm: number | null;
  /** True when the frames are already scaled with the player's height. */
  scaled?: boolean;
  video?: string | null;
}

// Reading the body

/** The path of each body part, one point per frame, on the measured side or as the middle of both. */
class Track {
  t: number[];
  private paths = new Map<Part, V[]>();
  constructor(readonly frames: PoseFrame[], private side: Side | null) { this.t = frames.map((f) => f.t); }

  path(part: Part): V[] {
    let p = this.paths.get(part);
    if (!p) {
      const at = (s: Side) => (part === 'ear' ? (s === 'left' ? J.leftEar : J.rightEar) : part === 'heel' ? (s === 'left' ? J.leftHeel : J.rightHeel) : part === 'toe' ? (s === 'left' ? J.leftFoot : J.rightFoot) : sideJoints(s)[part]);
      const ids = this.side ? [at(this.side)] : [at('left'), at('right')];
      p = this.frames.map(({ joints: j }) => [0, 1, 2].map((k) => ids.reduce((s, i) => s + j[i * 3 + k], 0) / ids.length) as V);
      this.paths.set(part, p);
    }
    return p;
  }

  /** Where a part was at this moment, evened out over its neighbours in time. */
  at(part: Part, t: number, sigma: number): V { return smooth(this.t, this.path(part), t, sigma); }

  /** The camera really saw these parts then, in seven of ten frames, and did not only guess them. */
  saw(parts: ('elbow' | 'wrist')[], from: number, to: number): boolean {
    const some = this.frames.filter((f) => f.picture && f.t >= from && f.t <= to), sides: Side[] = this.side ? [this.side] : ['left', 'right'];
    const clear = some.filter((f) => sides.some((s) => parts.every((p) => pic(f, sideJoints(s)[p], 2) >= 0.5)));
    return clear.length >= some.length * 0.7;
  }

  /** Angle at the middle joint, in degrees. The joints are evened out first: noise always bends a straight leg. */
  angle(a: Part, mid: Part, b: Part, t: number, sigma: number): number {
    const m = this.at(mid, t, sigma);
    return between(minus(this.at(a, t, sigma), m), minus(this.at(b, t, sigma), m));
  }
}

const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function between(a: V, b: V): number {
  const m = Math.hypot(...a) * Math.hypot(...b);
  return m < 1e-9 ? 0 : Math.acos(Math.max(-1, Math.min(1, dot(a, b) / m))) * DEG;
}
const middle = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : NaN);

/** Weighted straight-line fit around t, so a steady movement is not dragged behind. Widens by itself when frames are sparse. */
function smooth(ts: number[], ps: V[], t: number, sigma: number): V {
  let lo = 0, hi = ts.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < t - 3 * sigma) lo = m + 1; else hi = m; }
  let w = 0, wx = 0, wxx = 0;
  const y: V = [0, 0, 0], xy: V = [0, 0, 0];
  let near = 0, gap = Infinity;
  for (let i = lo; i < ts.length && ts[i] <= t + 3 * sigma; i++) {
    const x = ts[i] - t, k = Math.exp(-0.5 * (x / sigma) ** 2);
    w += k; wx += k * x; wxx += k * x * x;
    for (let c = 0; c < 3; c++) { y[c] += k * ps[i][c]; xy[c] += k * x * ps[i][c]; }
  }
  if (w < 1e-6) {
    ts.forEach((v, i) => { if (Math.abs(v - t) < gap) { gap = Math.abs(v - t); near = i; } });
    return ps[near] ?? [0, 0, 0];
  }
  const d = w * wxx - wx * wx;
  return [0, 1, 2].map((c) => (d > w * w * sigma * sigma * 0.05 ? (wxx * y[c] - wx * xy[c]) / d : y[c] / w)) as V;
}

/** The side the tracker really saw, or null when both are there. */
export function sideSeen(seen: number[][] | undefined): Side | null {
  if (!seen?.length) return null;
  const share = (s: Side) => { const j = sideJoints(s); return seen.filter((f) => f.includes(j.hip) && f.includes(j.knee) && f.includes(j.ankle)).length / seen.length; };
  const l = share('left'), r = share('right');
  return Math.min(l, r) > 0.8 ? null : l > r ? 'left' : 'right';
}

/**
 * Which frames to believe. Trackers sometimes put a whole body upside down for one or two frames in fast movement, with the
 * feet above the head. Such a frame is far from where its neighbours say the body is.
 */
export function believable(frames: PoseFrame[], side: Side | null): boolean[] {
  const k = new Track(frames, side), parts = (['hip', 'knee', 'ankle', 'shoulder'] as const).map((p) => k.path(p));
  return frames.map((f, i) => {
    if (parts[2][i][1] > parts[0][i][1] + 0.1) return false;
    const near: number[] = [];
    for (let j = Math.max(0, i - 6); j < Math.min(frames.length, i + 7); j++) if (j !== i && Math.abs(frames[j].t - f.t) < 140) near.push(j);
    if (near.length < 4) return true;
    return parts.every((p) => { const m = [0, 1, 2].map((c) => middle(near.map((j) => p[j][c]))); return Math.hypot(p[i][0] - m[0], p[i][1] - m[1]) < 0.5; });
  });
}

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };

// When the feet left the floor

/** The points under a foot that show when it leaves the floor, or its ankle when the tracker has no toes. */
function footPoints(seen: number[][] | undefined, side: Side | null): { ids: number[]; toes: boolean } {
  const toes = !seen || seen.some((s) => s.includes(J.leftFoot) || s.includes(J.rightFoot));
  const left = toes ? [J.leftHeel, J.leftFoot] : [J.leftAnkle], right = toes ? [J.rightHeel, J.rightFoot] : [J.rightAnkle];
  return { ids: side === 'left' ? left : side === 'right' ? right : [...left, ...right], toes };
}

/**
 * A jump away from the camera lands higher in the picture. Once those feet are
 * still, FloorTracker adopts the new floor and zeroes their apparent height in
 * one frame. Fit contact on a single floor so this reset cannot extend flight.
 * Require a stationary foot in both the picture and the height trace. A real
 * descending foot, a cut in the film or a missing picture is not a floor reset.
 */
function floorOffsets(frames: PoseFrame[]): number[] {
  let offset = 0;
  const feet = [J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
  const bottom = (f: PoseFrame) => Math.max(...feet.map(j => f.picture![j * 3 + 1]));
  return frames.map((f, i) => {
    const prev = frames[i - 1];
    if (!prev?.picture || !f.picture || f.footHeight !== 0 || !(prev.footHeight >= 0.06) || f.t - prev.t > 100) return offset;
    if (!(Math.abs(bottom(f) - bottom(prev)) <= 0.015)) return offset;
    let j = i - 1;
    while (j > 0 && prev.t - frames[j].t < 120) {
      if (frames[j].t - frames[j - 1].t > 100 || Math.abs(frames[j - 1].footHeight - prev.footHeight) > 0.04) return offset;
      j--;
    }
    if (prev.t - frames[j].t >= 120) offset += prev.footHeight;
    return offset;
  });
}

/**
 * Finds take-off and landing from the frames alone. The feet follow free fall while they are up, so all frames of the
 * flight help to place both ends, and the answer is finer than the time between two frames. With the take-off known, only
 * the landing is looked for, which places it better.
 */
export function findContact(frames: PoseFrame[], seen?: number[][], side: Side | null = sideSeen(seen), left?: number): Contact | null {
  if (frames.length < 10) return null;
  const k = new Track(frames, side), ts = k.t, first = ts[0], last = ts[ts.length - 1];
  const floor = floorOffsets(frames);
  const hip = k.path('hip').map(([x, y, z], i): V => [x, y + floor[i], z]), grid = every(first, last, 10);
  let peak = first, high = -Infinity;
  for (const t of grid) { const y = smooth(ts, hip, t, 40)[1]; if (y > high) { high = y; peak = t; } }

  const { ids, toes } = footPoints(seen, side), foot = ids.map((i) => frames.map((f, n) => f.joints[i * 3 + 1] + floor[n])), lift = toes ? 0 : TOES_LIFT;
  /** How high each point sits while it stands on the floor. The floor after a long jump is another part of the picture. */
  const rest = (from: number, to: number) => {
    const i = ts.map((_, n) => n).filter((n) => ts[n] >= from && ts[n] <= to);
    return i.length < 3 ? null : foot.map((y) => middle(i.map((n) => y[n])));
  };
  // A long jump lands on the heels, with the ankle already low. A jump straight up lands on the toes.
  const ankles = k.path('ankle'), early = ankles.filter((_, i) => ts[i] < peak - 550), late = ankles.filter((_, i) => ts[i] > peak + 550);
  const gone = early.length && late.length ? Math.hypot(...[0, 2].map((c) => middle(late.map((p) => p[c])) - middle(early.map((p) => p[c])))) : 0;
  const catchLift = lift * Math.max(0, 1 - gone / 0.6);

  const near = ts.map((_, i) => i).filter((i) => Math.abs(ts[i] - peak) < 620);
  if (near.length < 6) return null;
  let a = peak - 230, b = peak + 230, best = Infinity;
  let before = rest(peak - 1000, peak - 400) ?? rest(first, peak - 300), after = rest(peak + 420, peak + 900) ?? rest(peak + 330, last);
  if (!before || !after) return null;
  /** How badly this pair of moments explains the feet. Legs that bend or swing in the air are allowed, up to a point. */
  const cost = (a: number, b: number, some: number[]) => {
    let mm = 0, mr = 0, rr = 0;
    const T = b - a;
    for (const i of some) {
      const t = ts[i], u = Math.max(0, Math.min(1, (t - a) / T));
      let up = Infinity, base = 0, bend = 0;
      for (let p = 0; p < foot.length; p++) up = Math.min(up, foot[p][i] - before![p] - (after![p] - before![p]) * u);
      if (t > a && t < b) { base = lift + (catchLift - lift) * u + (G / 2) * ((t - a) / 1000) * ((b - t) / 1000); bend = Math.sin(Math.PI * u) ** 2; }
      else if (lift && t <= a && t > a - 90) base = lift * (1 - (a - t) / 90) ** 2.5;
      else if (catchLift && t >= b && t < b + 60) base = catchLift * (1 - (t - b) / 60);
      const r = up - base;
      rr += r * r; mr += bend * r; mm += bend * bend;
    }
    const tuck = mm > 0 ? Math.max(-0.14, Math.min(0.45, mr / mm)) : 0;
    return rr - 2 * tuck * mr + tuck * tuck * mm;
  };
  const look = (as: number[], bs: number[], some: number[]) => {
    best = Infinity;
    let x0 = a, y0 = b;
    for (const x of as) for (const y of bs) if (y - x > 90) { const c = cost(x, y, some); if (c < best) { best = c; x0 = x; y0 = y; } }
    a = x0; b = y0;
  };
  // A rough look with a few frames first. Then the floor right before and after, and all frames close to the answer.
  const some = near.filter((_, n) => n % Math.ceil(near.length / 40) === 0);
  const from = (list: number[]) => (left === undefined ? list : [left]);
  look(from(every(peak - 480, peak - 20, 20)), every(peak + 20, peak + 480, 20), some);
  before = rest(a - 520, a - 110) ?? before; after = rest(b + 90, b + 480) ?? after;
  look(from(every(a - 60, a + 60, 12)), every(b - 60, b + 60, 12), near);
  look(from(every(a - 9, a + 9, 3)), every(b - 9, b + 9, 3), near);

  const inAir = near.filter((i) => ts[i] > a && ts[i] < b);
  if (inAir.length < 3 || b - a > MAX_FLIGHT) return null;
  const fall = parabola(inAir.map((i) => ts[i] - a), inAir.map((i) => hip[i][1]));
  const spread = Math.sqrt(best / near.length), step = (b - a) / inAir.length;
  const loose = 4 + (spread * 1000) / 2.5 / Math.sqrt(Math.max(1, inAir.length / 4));
  // The body must really be in free fall between the two, otherwise this is a step or a stretch.
  if (b - a > 260 && fall && (fall.g < 4 || fall.g > 17)) return null;
  if (spread > 0.09) return null;
  return { takeoff: a, land: b, offMs: Math.round((loose + step * 0.12 + (toes ? 0 : 7)) * 10) / 10 };
}

/** Least squares y = c + v t - g/2 t² with t in ms in, metres and seconds out. */
function parabola(ts: number[], ys: number[]): { c: number; v: number; g: number } | null {
  if (ts.length < 4) return null;
  const m = ts.reduce((a, b) => a + b, 0) / ts.length, s = [0, 0, 0, 0, 0], r = [0, 0, 0];
  ts.forEach((t, i) => { const x = (t - m) / 1000; for (let p = 0; p < 5; p++) s[p] += x ** p; for (let p = 0; p < 3; p++) r[p] += ys[i] * x ** p; });
  const [A, B, C, D, E] = s;
  const det = A * (C * E - D * D) - B * (B * E - C * D) + C * (B * D - C * C);
  if (Math.abs(det) < 1e-12) return null;
  const q = (A * (C * r[2] - D * r[1]) - B * (B * r[2] - C * r[1]) + r[0] * (B * D - C * C)) / det;
  const l = (A * (r[1] * E - D * r[2]) - r[0] * (B * E - C * D) + C * (B * r[2] - C * r[1])) / det;
  const c = (r[0] - B * l - C * q) / A, x0 = -m / 1000;
  return { c: c + l * x0 + q * x0 * x0, v: l + 2 * q * x0, g: -2 * q };
}

// The AirPod's own clock on the jump

/**
 * Which places can time a flight. A swinging hand, foot or thigh is pulled outwards, so an AirPod there is not weightless for
 * the whole flight: in the pocket it reads about 30 ms short on made-up jumps, and at the ankle and wrist it mostly fails.
 */
export const TIMES_FLIGHT: Record<Place, { high: boolean; far: boolean }> = {
  waist: { high: true, far: true },
  ears: { high: true, far: true },
  pocket: { high: false, far: false },
  foot: { high: false, far: false },
  wrist: { high: false, far: false },
};

/**
 * The time in the air as the AirPod felt it: nothing pulls on it between take-off and landing. Uses only the size of what
 * it feels, so it does not matter which way it points. Null when it never felt weightless for long enough.
 */
export function airFlight(samples: AirSample[], from = -Infinity, to = Infinity): (Contact & { impact: number }) | null {
  const EDGE = 0.5, s = samples.filter((x) => x.t >= from && x.t <= to);
  let best: (Contact & { impact: number }) | null = null;
  for (let i = 1; i < s.length; i++) {
    if (!(s[i - 1].total >= EDGE && s[i].total < EDGE)) continue;
    let k = i;
    while (k < s.length && s[k].total < EDGE) k++;
    if (k >= s.length) break;
    const cross = (p: AirSample, q: AirSample) => p.t + ((EDGE - p.total) / (q.total - p.total)) * (q.t - p.t);
    // A real AirPod reads 25 times a second. A straight line to the big hit of a landing would cross too early, by 15 ms on made-up jumps.
    const takeoff = cross(s[i - 1], s[i]), land = s[k].total > 1.5 ? (s[k - 1].t + s[k].t) / 2 : cross(s[k - 1], s[k]), inside = s.slice(i, k);
    const gaps = s.slice(i - 1, k + 1).map((x, n, all) => (n ? x.t - all[n - 1].t : 0)), gap = Math.max(...gaps);
    const impact = Math.max(...s.filter((x) => x.t > land - 10 && x.t < land + 250).map((x) => x.total));
    const length = land - takeoff;
    if (length >= MIN_FLIGHT && length <= MAX_FLIGHT && gap < 90 && inside.length >= 5 && middle(inside.map((x) => x.total)) < 0.35 && impact > 1.4 && (!best || length > best.land - best.takeoff)) {
      best = { takeoff, land, impact, offMs: Math.round((4 + gap * 0.35) * 10) / 10 };
    }
    i = k;
  }
  return best;
}

/** Two flight times side by side. Null when the AirPod could not time this jump. */
export function checkFlight(clip: JumpClip, air: AirSample[], place: Place): { place: Place; cameraMs: number; airpodMs: number; agree: boolean } | null {
  const where = TIMES_FLIGHT[place];
  if (!(clip.exercise === 'broadjump' ? where.far : where.high) || clip.rep.flightMs == null || clip.rep.seenBy === 'airpods') return null;
  const a = airFlight(air, clip.takeoff - 500, clip.land + 700);
  if (!a) return null;
  const camera = clip.rep.flightMs, off = clip.heightError === null ? 30 : (clip.heightError / 100 / ((G * camera) / 4000)) * 1000;
  return { place, cameraMs: Math.round(camera), airpodMs: Math.round(a.land - a.takeoff), agree: Math.abs(a.land - a.takeoff - camera) <= Math.max(25, off + 2 * a.offMs) };
}

const heightFor = (ms: number) => ((G * (ms / 1000) ** 2) / 8) * 100;
const heightOff = (ms: number, offMs: number) => ((G * (ms / 1000)) / 4) * ((offMs * 1.5) / 1000) * 100;
const to1 = (v: number) => Math.round(v * 10) / 10;

// The whole jump

export function measureJump(input: JumpInput): JumpClip | null {
  const { exercise, bodyHeightCm, air = [] } = input, side = input.side ?? sideSeen(input.seen);
  const good = believable(input.frames, side), seen = input.seen?.filter((_, i) => good[i]);
  let frames = input.frames.filter((_, i) => good[i]);
  if (frames.length < 10) return null;
  const stature = bodyHeightCm && bodyHeightCm > 90 && bodyHeightCm < 240 ? bodyHeightCm / 100 : null;
  let sized = !!stature && !!input.scaled;
  if (stature && !input.scaled) {
    const s = bodyScale(frames, side, stature);
    if (s) { sized = true; frames = frames.map((f) => ({ ...f, joints: f.joints.map((v) => v * s), footHeight: f.footHeight * s })); }
  }
  const contact = input.contact ?? findContact(frames, seen, side);
  if (!contact) return null;
  const { takeoff, land } = contact, flightMs = land - takeoff, shown = takeoff + (input.late ?? 0);
  if (flightMs < MIN_FLIGHT || flightMs > MAX_FLIGHT) return null;

  const k = new Track(frames, side), far = exercise === 'broadjump', first = k.t[0], last = k.t[k.t.length - 1];
  const hipY = (t: number, s = 45) => k.at('hip', t, s)[1];
  const lowest = (from: number, to: number, f: (t: number) => number) => {
    let at = from, v = Infinity;
    for (const t of every(Math.max(first, from), Math.min(last, to), 10)) { const y = f(t); if (y < v) { v = y; at = t; } }
    return { at, v };
  };

  const dip = lowest(takeoff - 900, takeoff - 60, hipY), before = first < dip.at - 150;
  // People start slowly, and a body at rest sways too. The first 30% of the way down takes about 37% of the time.
  let start = dip.at, sank = 0;
  if (before) {
    const high = Math.max(...every(Math.max(first, dip.at - 1300), dip.at, 20).map((t) => hipY(t, 55))), edge = high - (high - dip.v) * 0.3;
    let t = dip.at;
    while (t > first && hipY(t, 55) < edge) t -= 5;
    start = Math.max(first, dip.at - (dip.at - t) / 0.63);
    sank = high - dip.v;
  }
  // Nothing is said about the dip or the arms when the tracker did not have the body then.
  const had = hadBody(frames, side, takeoff), dipSeen = before && had(dip.at - 160, dip.at + 160);
  const whole = dipSeen && start > first + 20 && sank > 0.05;

  const knee = (t: number, s = 28) => k.angle('hip', 'knee', 'ankle', t, s);
  const low = lowest(dip.at - 160, Math.min(dip.at + 160, takeoff - 40), (t) => knee(t, 35)).v;
  const straight = -lowest(shown - 60, shown + 30, (t) => -knee(t, 20)).v;
  const caught = lowest(land, land + 650, (t) => knee(t, 35)), landed = last > caught.at + 60 && last > land + 200;

  // Free fall gives the speed at take-off and the highest point.
  const flying = k.t.map((_, i) => i).filter((i) => k.t[i] >= takeoff && k.t[i] <= land), hips = k.path('hip');
  const path = parabola(flying.map((i) => k.t[i] - takeoff), flying.map((i) => hips[i][1]));
  const rise = path && path.g > 5 && path.g < 15 ? (path.v / path.g) * 1000 : flightMs / 2;
  const top = takeoff + Math.min(flightMs * 0.8, Math.max(flightMs * 0.2, rise));

  const stood = (part: Part, from: number, to: number): V | null => {
    const near = k.t.map((_, i) => i).filter((i) => k.t[i] >= from && k.t[i] <= to), p = k.path(part);
    return near.length < 2 ? null : [0, 1, 2].map((c) => middle(near.map((i) => p[i][c]))) as V;
  };
  const from = stood('ankle', takeoff - 700, takeoff - 130), onto = stood('ankle', land + 70, land + 420);
  const travel: V | null = from && onto ? [onto[0] - from[0], 0, onto[2] - from[2]] : null, gone = travel ? Math.hypot(...travel) : 0;

  const aside = input.facing !== 0, seenIn = far ? pictureJump(frames, shown, land) : null;
  // One towards or away from the camera moves the floor under the feet, which looks like an early landing: a real one came
  // out 106 ms short. So there is no height, and the distance from the picture is a rough one. Without the picture there is none.
  const askew = far && (seenIn ? seenIn.turned > TOO_FAR_TURNED : !aside || (input.turned ?? 0) > SIDE_ON);
  let takeoffAngle: number | null = null;
  if (far && !askew && travel && gone > 0.3 && flying.length >= 4) {
    // In the picture where there is one, for the same reason as the distance.
    const metres = seenIn ? (stature ?? 1.75) / seenIn.size : 0, way = Math.sign(travel[0]) / Math.cos((seenIn?.turned ?? 0) / DEG);
    const spot = (i: number, c: number) => ((pic(frames[i], J.leftHip, c) + pic(frames[i], J.rightHip, c)) / 2) * metres;
    const along = flying.map((i) => (seenIn ? spot(i, 0) * way : dot(hips[i], travel) / gone)), up = flying.map((i) => (seenIn ? -spot(i, 1) : hips[i][1])), ts = flying.map((i) => (k.t[i] - takeoff) / 1000);
    const mt = ts.reduce((a, b) => a + b, 0) / ts.length, ma = along.reduce((a, b) => a + b, 0) / along.length;
    const vx = ts.reduce((s, t, i) => s + (t - mt) * (along[i] - ma), 0) / ts.reduce((s, t) => s + (t - mt) ** 2, 0);
    // Free fall is known, so only the start speed is left to find. That is far steadier than fitting both.
    const ys = up.map((y, n) => y + (G / 2) * ts[n] ** 2), my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const vy = ts.reduce((s, t, i) => s + (t - mt) * (ys[i] - my), 0) / ts.reduce((s, t) => s + (t - mt) ** 2, 0);
    if (vx > 0.3) takeoffAngle = to1(Math.atan2(vy, vx) * DEG);
  }
  const distance = seenIn ? stature && seenIn.length * stature * 100 : !askew && far && !frames[0].picture && sized && travel && stature && !wasLost(frames, side, takeoff) ? gone * 100 - (TOE_AHEAD + HEEL_BEHIND) * stature * 100 : null;

  const swing = whole && aside && had(start - 150, takeoff - 40) ? armSwing(k, start - 150, takeoff - 40, dip.at, travel && gone > 0.3 ? travel : input.facing ? [input.facing, 0, 0] : null) : null;
  const felt = air.length ? airFlight(air, takeoff - 500, land + 700) : null;
  // Apple reads one AirPod and an app cannot choose which. With one in the ear and one elsewhere, nobody knows where a hit was
  // felt. Only with both in the ears it is certain. The time in the air is the same for the whole body, so that stays.
  const hit = input.place === 'ears' ? air.filter((s) => s.t > land - 40 && s.t < land + 300) : [], impact = hit.length >= 5 ? Math.max(...hit.map((s) => s.total)) : null;

  const rep: Rep = {
    n: input.n, start: whole ? start : Math.max(first, dip.at), bottom: dip.at, end: Math.min(last, Math.max(caught.at + 200, land + 250)),
    seenBy: impact !== null || felt ? 'both' : 'camera',
    lowAngle: dipSeen && aside ? Math.round(low) : null, lineOff: null, downMs: whole ? Math.round(dip.at - start) : null, upMs: dipSeen || !before ? Math.round(shown - dip.at) : null, shake: null, headTilt: null,
    heightCm: askew ? null : to1(heightFor(flightMs)), distanceCm: distance !== null && distance > 20 ? Math.round(distance) : null, flightMs: askew ? null : Math.round(flightMs),
    extendAngle: aside ? Math.round(straight) : null, armSwing: swing, takeoffAngle, landAngle: landed && aside ? Math.round(caught.v) : null, impact: impact === null ? null : to1(impact),
  };
  return { exercise, rep, frames, takeoff, top, land, stepped: stepped(frames, land), heightError: askew ? null : to1(Math.max(0.3, heightOff(flightMs, contact.offMs + (far ? TURN_MS * (seenIn?.turned ?? 0) : TURN_MS_UP * (input.turned ?? 0))))), distanceErrorCm: rep.distanceCm != null && seenIn && stature ? Math.ceil(seenIn.off * stature * 100) : null, video: input.video ?? null };
}

/** A step after the landing: heel and toe of one foot both moved on by this share of the body, about 20 cm. Feet that only turn or that the tracker shakes stay below it. */
const STEP = 0.12;
function stepped(all: PoseFrame[], land: number): boolean {
  const some = all.filter((f) => f.picture && f.t > land + 70), first = some.filter((f) => f.t < land + 240), last = some.slice(-4);
  if (first.length < 2 || !last.length || last[0].t < land + 300) return false;
  const size = middle(all.filter((f) => f.picture).map((f) => Math.max(pic(f, J.leftFoot, 1), pic(f, J.rightFoot, 1)) - (pic(f, J.leftEar, 1) + pic(f, J.rightEar, 1)) / 2));
  return ([[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]] as const).some((foot) => {
    // The first picture after the landing: a quick step has begun before the middle of them.
    const [heel, toe] = foot.map((i) => (middle(last.map((f) => pic(f, i))) - pic(first[0], i)) / size);
    return heel * toe > 0 && Math.min(Math.abs(heel), Math.abs(toe)) > STEP;
  });
}

// How far, in the picture

/**
 * The image width and lens magnification use the same units as picture.x (picture heights). A phone or laptop camera
 * sees about 65 degrees across. Only the angle rests on this, and a small change of size between take-off and landing.
 */
const LENS = 1.4;
const width = (f: PoseFrame) => f.pictureAspect && Number.isFinite(f.pictureAspect) && f.pictureAspect > 0 ? f.pictureAspect : 16 / 9;
const centre = (f: PoseFrame) => width(f) / 2;
/** The camera stands about half a player's height above the floor. That says how far away a foot is that shows lower or higher. */
const CAMERA_UP = 0.55;
/**
 * Ears above toes for someone who stands, as a share of the height they would type in. In the films the points give 0.906 of
 * the height from sole to hair, and shoes and hair add 2% to a barefoot height.
 */
const EARS_OVER_TOES = 0.924;
/** Shoulder to ankle in the picture during a jump, as the same kind of share. Over the bend, the stretch and the flight. */
const LIMBS = 0.8;
/** How long before the take-off the player already stands where he jumps. */
const RULER_MS = 1200;
/** The model puts its toe and heel points inside the shoe. Together that is this share of the height, by hand on two filmed jumps. */
const IN_SHOE = 0.048;
/**
 * A floor that moves in the picture, or feet that point at the camera, blur the moments of take-off and landing: by this many
 * milliseconds for each degree of turn, for a broad jump and for a high jump. From made-up jumps.
 */
const TURN_MS = 1.6, TURN_MS_UP = 0.6;
/** Turned further than this a broad jump gets a distance with a wide error, and no height: when he landed is not sure enough. */
export const TOO_FAR_TURNED = 40;

const pic = (f: PoseFrame, i: number, c = 0) => f.picture![i * 3 + c];
/**
 * The same limit as in pose.ts: the model also puts bodies on trees, and then it does not see the legs. Someone at a desk gets
 * legs too, sometimes with a high score, but under the picture.
 */
export function legSeen(f: PoseFrame): boolean {
  if (!f.picture) return true;
  // Someone who jumps towards the camera has the feet a little under the picture for a moment, but never the knees.
  if ([J.leftKnee, J.rightKnee].some((i) => pic(f, i, 1) > 1.02) || [J.leftAnkle, J.rightAnkle].some((i) => pic(f, i, 1) > 1.12)) return false;
  const leg = (s: Side) => { const j = sideJoints(s); return pic(f, j.knee, 2) + pic(f, j.ankle, 2); };
  return Math.max(leg('left'), leg('right')) >= 1;
}

/** How much of the picture's height a body may fill. Nearer than this there is no room for a jump. */
const FILLS = 0.85;
/**
 * The whole player is really in the picture and not guessed: both hips, both knees, and one leg that is clearly seen down to
 * the ankle. The other leg hides behind it when someone stands side on, and then the tracker gives it only 0.3 of 1.
 */
export function wholeSeen(f: PoseFrame, fills = FILLS): boolean {
  if (!f.picture) return true;
  const inside = (i: number) => pic(f, i, 1) > 0 && pic(f, i, 1) < 1 && pic(f, i) > 0 && pic(f, i) < width(f), clear = (i: number) => inside(i) && pic(f, i, 2) >= 0.5;
  const low = Math.max(...[J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].map((i) => pic(f, i, 1))), top = Math.min(...[J.nose, J.leftEar, J.rightEar].map((i) => pic(f, i, 1)));
  return clear(J.leftHip) && clear(J.rightHip) && inside(J.leftKnee) && inside(J.rightKnee) && ((clear(J.leftKnee) && clear(J.leftAnkle)) || (clear(J.rightKnee) && clear(J.rightAnkle)))
    && (low - top) / 0.92 <= fills;
}

/**
 * The length of a jump from toe to heel, measured in the picture with the player as the ruler, all in body heights. The model's
 * own metres are no use for this: it judges a turned body by the camera's line of sight, so a player at the edge of a wide
 * picture reads as turned up to 30 degrees while jumping exactly across it. Where the feet stand in the picture shows the real way.
 */
export function pictureJump(all: PoseFrame[], takeoff: number, land: number): { length: number; off: number; turned: number; size: number } | null {
  const frames = all.filter((f) => f.picture && legSeen(f)), feet = [[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]] as const;
  const during = (from: number, to: number) => frames.filter((f) => f.t >= from && f.t <= to);
  // A busy computer gives few pictures. Then the ones a little further from the moment must do: the feet stand still there.
  const few = during(takeoff - 260, takeoff - 20).length < 2 || during(land + 30, land + 170).length < 2;
  const near = (from: number, to: number, wide: [number, number]) => { const best = during(from, to); return best.length < 2 ? during(...wide) : best; };
  const push = near(takeoff - 260, takeoff - 20, [takeoff - 450, takeoff]), touch = near(land + 30, land + 170, [land, land + 350]), stand = near(land + 60, land + 400, [land, land + 700]);
  if (!push.length || !touch.length || !stand.length) return null;
  const at = (some: PoseFrame[], i: number, c = 0) => middle(some.map((f) => pic(f, i, c))), toes = (some: PoseFrame[]) => (at(some, J.leftFoot, 1) + at(some, J.rightFoot, 1)) / 2;
  const y0 = toes(push), y1 = toes(stand);

  // Standing straight at the place of the take-off is the best ruler. Before that the player may have walked there from the camera, and
  // looked much larger: one real jump of 141 cm read 92 that way.
  const tall = frames.filter((f) => f.t > takeoff - RULER_MS && f.t < takeoff - 150 && (['left', 'right'] as const).every((s) => {
    const j = sideJoints(s), [h, k, a] = [j.hip, j.knee, j.ankle].map((i) => [pic(f, i), pic(f, i, 1), 0] as V);
    return between(minus(h, k), minus(a, k)) > 160;
  }) && Math.abs((pic(f, J.leftFoot, 1) + pic(f, J.rightFoot, 1)) / 2 - y0) < 0.03).map((f) => (pic(f, J.leftFoot, 1) + pic(f, J.rightFoot, 1) - pic(f, J.leftEar, 1) - pic(f, J.rightEar, 1)) / 2);
  const limbs = (some: PoseFrame[]) => some.map((f) => Math.max(...(['left', 'right'] as const).map((s) => {
    const j = sideJoints(s), p = [j.shoulder, j.hip, j.knee, j.ankle];
    return p.slice(1).reduce((sum, i, n) => sum + Math.hypot(pic(f, i) - pic(f, p[n]), pic(f, i, 1) - pic(f, p[n], 1)), 0);
  }))).sort((a, b) => a - b), long = limbs(during(takeoff - 700, land + 60));
  const stood = tall.length >= 4, size = stood ? middle(tall) / EARS_OVER_TOES : long[Math.floor(long.length * 0.7)] / LIMBS;
  if (!(size > 0.12)) return null;

  // How much nearer the player landed shows twice. A foot further down in the picture is nearer, which is sharp for a small
  // change, but by how much depends on the height and tilt of the camera. And the bent body looks bigger, which is rougher.
  const lower = (y1 - y0) / (CAMERA_UP * size), bent = limbs(during(takeoff - 380, takeoff - 100)), bigger = bent.length ? middle(limbs(stand)) / middle(bent) - 1 : 0;
  const w1 = 1 / (0.012 + 0.5 * Math.abs(lower)) ** 2, w2 = bent.length ? 1 / 0.04 ** 2 : 0, loose = 1 / Math.sqrt(w1 + w2);
  const grown = Math.min(2.4, Math.max(0.45, 1 + (lower * w1 + bigger * w2) / (w1 + w2))), away = LENS / size;

  const horizontal = (some: PoseFrame[], i: number) => middle(some.map(f => pic(f, i) - centre(f)));
  const ahead = feet.map(([heel, toe]) => horizontal(touch, heel) / (size * grown) - horizontal(push, toe) / size);
  const side = (ahead[0] + ahead[1]) / 2, deep = away * (1 / grown - 1), whole = Math.hypot(side, deep), length = whole - IN_SHOE;
  const turned = Math.atan2(Math.abs(deep), Math.abs(side)) * DEG;
  const landed = (horizontal(touch, J.leftHeel) + horizontal(touch, J.rightHeel)) / 2, slip = Math.abs(side * (landed / size) + deep * away) / whole / grown ** 2;
  const off = Math.hypot((stood ? 0.04 : 0.08) * length, 0.02, Math.abs(ahead[0] - ahead[1]) / 4, 2 * loose * slip, 0.0035 * turned * length, few ? 0.06 : 0, turned > TOO_FAR_TURNED ? 0.2 * length : 0);
  return { length, off, turned, size };
}

/** Shoulder to hip to knee to ankle, as a share of body height (Winter's tables). */
const LONG_BONES = 0.288 + 0.245 + 0.246;

/**
 * True when the tracker had not found the body properly just before the jump. It then shows it far too small, and the page's
 * metre scale, learnt from those frames, is still moving during the jump: one real jump read 107 to 154 cm that way, and
 * 206 to 212 with a steady scale. Nothing in the frames can put that right, so there is no distance.
 */
function wasLost(frames: PoseFrame[], side: Side | null, takeoff: number) {
  const long = longBones(frames, side), near = long.filter((_, i) => Math.abs(frames[i].t - takeoff) < 250), size = near.length ? middle(near) : 0;
  const before = long.filter((_, i) => frames[i].t > takeoff - 1500 && frames[i].t < takeoff - 100);
  return before.filter((v) => v < size * 0.75).length > before.length / 3;
}

/**
 * Asks if the tracker had the body between two moments. Before it finds the player it can hold on to something else: then it
 * does not see the legs, or the bones are much shorter than at take-off. One real jump read a dip of 50 degrees that way.
 */
function hadBody(frames: PoseFrame[], side: Side | null, takeoff: number) {
  const long = longBones(frames, side), size = middle(long.filter((_, i) => Math.abs(frames[i].t - takeoff) < 250));
  const lost = frames.filter((f, i) => !legSeen(f) || long[i] < size * 0.75);
  return (from: number, to: number) => { const between = (f: PoseFrame) => f.t >= from && f.t <= to; return lost.filter(between).length <= frames.filter(between).length / 10; };
}

function longBones(frames: PoseFrame[], side: Side | null) {
  const k = new Track(frames, side), [s, h, n, a] = (['shoulder', 'hip', 'knee', 'ankle'] as const).map((p) => k.path(p));
  return frames.map((_, i) => Math.hypot(...minus(s[i], h[i])) + Math.hypot(...minus(h[i], n[i])) + Math.hypot(...minus(n[i], a[i])));
}

/**
 * Metres in the frames to real metres: the long bones against the height the player typed in. Bones keep their length when
 * the body bends. A turned one only looks shorter, so a high share is used and not the middle.
 */
export function bodyScale(frames: PoseFrame[], side: Side | null, stature: number): number | null {
  const long = longBones(frames, side).sort((x, y) => x - y);
  const size = long[Math.floor(long.length * 0.7)];
  return size > 0.5 ? (stature * LONG_BONES) / size : null;
}

/**
 * Which side of the player faces the camera, and which way the player faces: 1 is right, -1 is left, 0 is towards or away
 * from the camera. From the depth of shoulders and hips, for trackers that report every joint.
 */
export function viewOf(frames: PoseFrame[]): { side: Side; facing: 1 | -1 | 0; turned: number } {
  // The model sees the body along the camera's line of sight. Turned back by that angle, side on means along the picture.
  const sight = frames.map((f) => (f.picture ? Math.atan(((pic(f, J.leftHip) + pic(f, J.rightHip)) / 2 - centre(f)) / LENS) : 0)), lines = new Map(frames.map((f, i) => [f, [Math.cos(sight[i]), Math.sin(sight[i])]]));
  const x = (f: PoseFrame, i: number, c = 0) => { const [cos, sin] = lines.get(f)!, a = f.joints[i * 3], b = f.joints[i * 3 + 2]; return c ? a * sin + b * cos : a * cos - b * sin; }, mid = (f: (f: PoseFrame) => number) => middle(frames.map(f));
  const across = mid((f) => Math.abs(x(f, J.leftShoulder) - x(f, J.rightShoulder)) + Math.abs(x(f, J.leftHip) - x(f, J.rightHip)));
  const nearer = mid((f) => x(f, J.leftShoulder, 2) - x(f, J.rightShoulder, 2) + x(f, J.leftHip, 2) - x(f, J.rightHip, 2));
  // Seen from the right side the player faces right, unless the picture is a mirror. The feet settle it.
  const toes = mid((f) => x(f, J.leftFoot) + x(f, J.rightFoot) - x(f, J.leftHeel) - x(f, J.rightHeel));
  return { side: nearer > 0 ? 'left' : 'right', facing: across > Math.abs(nearer) ? 0 : toes >= 0 ? 1 : -1, turned: Math.atan2(across, Math.abs(nearer)) * DEG };
}

/** Leaning further forward than this, arms well behind the hips still lie along the back and read about 0. */
const LEANS = 45, CLEARLY_BACK = 20;
/**
 * The furthest the arms got behind the line of the back, in degrees. Null when the arm was hidden, or when it lies along the
 * back of someone who leans far forward: that looks like no swing, and the film shows the arms far behind.
 */
function armSwing(k: Track, from: number, to: number, dipAt: number, ahead: V | null): number | null {
  let forward = ahead;
  if (!forward) {
    // Knees only bend forwards, so at the bottom of the dip they show which way the player faces.
    const hip = k.at('hip', dipAt, 40), ankle = k.at('ankle', dipAt, 40), knee = k.at('knee', dipAt, 40);
    forward = [knee[0] - (hip[0] + ankle[0]) / 2, 0, knee[2] - (hip[2] + ankle[2]) / 2];
  }
  const size = Math.hypot(forward[0], forward[2]);
  if (size < 0.03) return null;
  if (!k.saw(['elbow', 'wrist'], from, to)) return null;
  let most = 0, back = -Infinity, lean = 0;
  for (const t of every(Math.max(k.t[0], from), to, 15)) {
    const s = k.at('shoulder', t, 40), down = minus(k.at('hip', t, 40), s), e = k.at('elbow', t, 40), w = k.at('wrist', t, 40);
    const arm: V = [(e[0] + w[0]) / 2 - s[0], (e[1] + w[1]) / 2 - s[1], (e[2] + w[2]) / 2 - s[2]];
    const flat = (v: V): [number, number] => [(v[0] * forward![0] + v[2] * forward![2]) / size, v[1]];
    const a = flat(arm), d = flat(down);
    // Turning from the back's own line towards the back is a swing backwards.
    let turn = (Math.atan2(a[1], a[0]) - Math.atan2(d[1], d[0])) * DEG;
    if (turn > 180) turn -= 360;
    if (turn < -180) turn += 360;
    // Shoulders do not go further back than this: beyond it the arms are over the head, on their way forward.
    if (turn <= -110) continue;
    most = Math.max(most, -turn);
    if (-turn > back) { back = -turn; lean = Math.atan2(-d[0], -d[1]) * DEG; }
  }
  return lean > LEANS && most < CLEARLY_BACK ? null : Math.round(most);
}

// Finding a jump while the player is being watched

/** A walk away from the camera, as the floor tracker sees it: longer than any flight, slower up (metres in 200 ms), down in one picture. */
const FLOATS_MS = 900, RISES = 0.17, DROPS = 0.15;
/** Watches live frames and says once when a jump is over. Walking, bending down and small hops do not count. */
export class JumpFinder {
  private frames: PoseFrame[] = [];
  private seen: number[][] | null = null;
  private quietUntil = -Infinity;
  private lookAt = -Infinity;

  push(f: PoseFrame, seen?: number[]): (Contact & { frames: PoseFrame[]; seen?: number[][] }) | null {
    if ((this.frames.length && f.t <= this.frames[this.frames.length - 1].t) || !legSeen(f)) return null;
    // A long gap means the old frames cannot be joined to the new ones.
    if (this.frames.length && f.t - this.frames[this.frames.length - 1].t > 400) { this.frames = []; this.seen = null; }
    this.land(f);
    this.frames.push(f);
    if (seen) (this.seen ??= []).push(seen);
    while (this.frames[0].t < f.t - 4000) { this.frames.shift(); this.seen?.shift(); }
    if (f.t < this.quietUntil || f.t < this.lookAt || f.t - this.frames[0].t < 1200) return null;
    this.lookAt = f.t + 60;

    const side = sideSeen(this.seen ?? undefined), rough = new Track(this.frames, side), hips = rough.path('hip').map((p) => p[1]), ankles = rough.path('ankle').map((p) => p[1]);
    let peak = 0;
    for (let i = 1; i < hips.length - 1; i++) { const y = middle([hips[i - 1], hips[i], hips[i + 1]]); if (rough.t[i] < f.t - 550 && rough.t[i] > f.t - 1100 && (!peak || y > hips[peak])) peak = i; }
    if (!peak) return null;
    const at = rough.t[peak], rest = this.frames.map((x, i) => (rough.t[i] < at - 750 || rough.t[i] > at + 900) && x.footHeight === 0), many = rest.filter(Boolean).length > 5;
    const calm = (v: number[]) => middle(v.filter((_, i) => (many ? rest[i] : rough.t[i] < at - 750 || rough.t[i] > at + 900))), standing = calm(hips);
    // A long, low jump leans so far forward that the hips hardly rise, but then the foot is well off the floor.
    if (!(hips[peak] > standing + 0.09 || (hips[peak] > standing - 0.04 && ankles[peak] > calm(ankles) + 0.14))) return null;
    const good = believable(this.frames, side), frames = this.frames.filter((_, i) => good[i]), seenGood = this.seen?.filter((_, i) => good[i]);
    const close = frames.map((x) => x.t > at - 1600), c = findContact(frames.filter((_, i) => close[i]), seenGood?.filter((_, i) => close[i]), side);
    if (!c || c.land - c.takeoff < MIN_FLIGHT || Math.abs((c.takeoff + c.land) / 2 - at) > 260) return null;
    if (f.t < c.land + 450) { this.lookAt = c.land + 450; return null; }
    // A real jump starts with a dip. When the hips hardly rose, it must be a clear one: walking lifts a foot too.
    const dip = Math.min(...hips.filter((_, i) => rough.t[i] > c.takeoff - 800 && rough.t[i] < c.takeoff - 60));
    // Someone the camera found only just before the jump was never seen standing. Then the feet must land somewhere else.
    const met = rough.t[0] < at - 750, way = (from: number, to: number) => middle(rough.path('ankle').filter((_, i) => rough.t[i] > from && rough.t[i] < to).map((p) => p[0]));
    if (met ? !(dip < standing - (hips[peak] > standing + 0.09 ? 0.06 : 0.09)) : !(Math.abs(way(c.land + 60, c.land + 400) - way(c.takeoff - 300, c.takeoff - 30)) > 0.8)) return null;
    this.quietUntil = f.t + 700;
    return { ...c, frames, seen: seenGood };
  }

  /**
   * Who walks away from the camera rises in the picture, and the body floats, up to 0.4 m on a real film, until the floor is found
   * again in one single picture. That was no flight: a flight is shorter, goes up fast, and comes down over several pictures.
   */
  private land(f: PoseFrame) {
    const all = this.frames, last = all[all.length - 1];
    if (!last || last.footHeight - f.footHeight < DROPS || f.footHeight > 0.05) return;
    let i = all.length;
    while (i > 0 && all[i - 1].footHeight > 0) i--;
    if (last.t - all[i].t < FLOATS_MS) return;
    for (let a = i, b = i; b < all.length; b++) { while (all[b].t - all[a].t > 200) a++; if (all[b].footHeight - all[a].footHeight > RISES) return; }
    for (; i < all.length; i++) { const { footHeight, joints } = all[i]; all[i] = { ...all[i], footHeight: 0, joints: joints.map((v, k) => (k % 3 === 1 ? v - footHeight : v)) }; }
  }

  recent(ms: number) { const { frames } = this, end = frames.length ? frames[frames.length - 1].t : 0; return frames.filter((f) => f.t > end - ms); }

  reset() { this.frames = []; this.seen = null; this.quietUntil = this.lookAt = -Infinity; }
}

/**
 * The moment the picture shows the feet off the floor: the lowest point of both feet has risen by this share of the body. A
 * shoe rolls onto its tip before it leaves, and then the points creep up by 5 to 8 cm. The fit in findContact took that for
 * the jump and was up to 52 ms early on four real broad jumps, most of all with the feet tucked high.
 */
const RISEN = 0.05;
function liftOff(frames: PoseFrame[], c: Contact): number | null {
  const all = frames.filter((f) => f.picture), low = (f: PoseFrame) => Math.max(...[J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].map((i) => pic(f, i, 1)));
  const still = all.filter((f) => f.t > c.takeoff - 500 && f.t < c.takeoff - 120);
  if (still.length < 4) return null;
  const floor = middle(still.map(low)), up = middle(all.map((f) => low(f) - (pic(f, J.leftEar, 1) + pic(f, J.rightEar, 1)) / 2)) * RISEN, risen = (f: PoseFrame) => floor - low(f) - up;
  const i = all.findIndex((f) => f.t > c.takeoff - 60 && risen(f) > 0);
  if (i < 1 || all[i].t > c.takeoff + 130) return null;
  const a = risen(all[i - 1]), b = risen(all[i]);
  return a < 0 ? all[i - 1].t - (a / (b - a)) * (all[i].t - all[i - 1].t) : all[i].t;
}
/**
 * How much later than the real take-off that is. On the four real jumps, against moments read from the film by eye (good to 17
 * ms), the take-off then comes out 5, 2, 7 and 27 ms early. Made-up jumps need 28 to 43 ms. The tape measure decides.
 */
const TAKEOFF_LATE_MS = 26;
/**
 * What can still be off at either end, with the share the frame rate adds. Set so that 95 of 100 made-up jumps stay inside it.
 * The four real broad jumps stay inside it too. The worst was a landing seen 51 ms early or 46 ms late.
 */
const LEFT_MS = 24, FRAME_SHARE = 0.37;
/** A hop to the start line is shorter than this. 280 ms is 9.6 cm. */
const SHORTEST_MS = 280;
/** The landing is over by then: the knees have reached their lowest point. */
const SETTLED_MS = 700;

/** Shoulder to ankle in the picture, along the longer leg. */
const limbLong = (f: PoseFrame) => Math.max(...(['left', 'right'] as const).map((s) => {
  const j = sideJoints(s), p = [j.shoulder, j.hip, j.knee, j.ankle];
  return p.slice(1).reduce((sum, i, n) => sum + Math.hypot(pic(f, i) - pic(f, p[n]), pic(f, i, 1) - pic(f, p[n], 1)), 0);
}));
/** Both feet this far up and the hips this far out of the dip, in body heights. Feet slower than this, in body heights a second and for this long, stand. Nobody jumps again sooner than `again` after a landing. */
const LEAP = { feet: 0.035, hips: 0.09, rises: 0.5, stands: 0.45, standsMs: 200, least: 180, most: 1000, wait: 800, again: 1000 };
/**
 * A jump in any direction, from the picture alone: both feet and the hips go up together, and then the feet stand. Who walks lifts one
 * foot at a time, and who gets up lifts none. The floor finder knows the moments better, but it needs a jump across the picture.
 */
export function leap(frames: PoseFrame[], after = -Infinity): Contact | null {
  const all = frames.filter((f) => f.picture && legSeen(f)), n = all.length, ts = all.map((f) => f.t);
  if (n < 12 || ts[n - 1] - ts[0] < 1200) return null;
  const size = middle(all.map(limbLong)) / LIMBS;
  if (!(size > 0.12)) return null;
  const path = (ids: number[], c: number) => { const v = all.map((f) => ids.reduce((s, i) => s + pic(f, i, c), 0) / ids.length / size); return v.map((_, i) => middle(v.slice(Math.max(0, i - 1), i + 2))); };
  const feet = [[J.leftAnkle, J.leftHeel, J.leftFoot], [J.rightAnkle, J.rightHeel, J.rightFoot]].map((ids) => [path(ids, 0), path(ids, 1)]), hips = path([J.leftHip, J.rightHip], 1);
  const rate = (v: number[], i: number) => {
    let a = i, b = i;
    while (a > 0 && ts[i] - ts[a - 1] <= 70) a--;
    while (b < n - 1 && ts[b + 1] - ts[i] <= 70) b++;
    if (a === i) a = Math.max(0, i - 1);
    if (b === i) b = Math.min(n - 1, i + 1);
    return ((v[b] - v[a]) / (ts[b] - ts[a])) * 1000;
  };
  const stands = (k: number) => feet.every(([x, y]) => Math.hypot(rate(x, k), rate(y, k)) < LEAP.stands);
  for (let i = 4; i < n - 2; i++) {
    if (ts[i] <= after) continue;
    const then = ts.map((_, k) => k).filter((k) => ts[k] >= ts[i] - 520 && ts[k] <= ts[i] - 110), dip = Math.max(...hips.filter((_, k) => ts[k] >= ts[i] - 500 && k <= i));
    if (then.length < 2 || dip - hips[i] < LEAP.hips || -rate(hips, i) < LEAP.rises || feet.some(([, y]) => middle(then.map((k) => y[k])) - y[i] < LEAP.feet)) continue;
    // Both feet stood just before. Who walks away from the camera also gets smaller and higher in the picture, with one foot always on its way.
    if (then.filter(stands).length * 4 < then.length * 3) continue;
    // His feet left the picture in the air and stayed out: he landed too close to the laptop.
    const later = frames.filter((f) => f.t > ts[i] + 100 && f.t < ts[i] + 100 + LEAP.wait), gone = later.findIndex((_, k) => !later.slice(k).some((x) => x.picture && legSeen(x)));
    if (gone >= 0 && later.length - gone >= 5 && later[gone].t < ts[i] + 500 && later[later.length - 1].t - later[gone].t > 300) return { takeoff: ts[i] - 25, land: later[gone].t + 150, offMs: 60 };
    for (let j = i + 1; j < n; j++) {
      if (ts[j] < ts[i] + LEAP.least) continue;
      if (ts[j] > ts[i] + LEAP.most) break;
      if (ts[n - 1] < ts[j] + LEAP.standsMs) return null;
      let k = j;
      while (k < n && ts[k] <= ts[j] + LEAP.standsMs && stands(k)) k++;
      if (k === n || ts[k] > ts[j] + LEAP.standsMs) return { takeoff: ts[i] - 25, land: ts[j], offMs: 60 };
    }
  }
  return null;
}

/** From live frames to measured jumps. One call per frame, for the page. */
export class JumpWatcher {
  private lookedAt = -Infinity;
  private after = -Infinity;
  private readonly finder = new JumpFinder();
  private found: (Contact & { frames: PoseFrame[]; leap?: boolean }) | null = null;
  private air_: AirSample[] = [];
  private from = Infinity;
  private n = 0;

  constructor(private readonly set: { exercise: JumpClip['exercise']; bodyHeightCm: number | null; place?: Place }) {}

  /** From this moment jumps count. The frames before it still show how the player stands. */
  begin(t: number) { this.from = t; }

  /** Every reading of the AirPod, wherever it is worn. */
  air(s: AirSample) {
    this.air_.push(s);
    while (this.air_[0].t < s.t - 8000) this.air_.shift();
  }

  /** Every tracked frame, the ones before begin() too. Gives a jump once, a moment after its landing. */
  push(f: PoseFrame, seen?: number[]): JumpClip | null {
    try {
      const hit = this.finder.push(f, seen);
      if (hit && hit.takeoff > this.after) this.found = hit;
      else if (!this.found && this.set.exercise === 'broadjump' && f.t - this.lookedAt > 100) {
        this.lookedAt = f.t;
        const near = this.finder.recent(3200), c = leap(near, this.after);
        // The floor finder goes first. This one speaks only when that one had nothing to say.
        if (c && f.t > c.land + LEAP.wait) { this.after = c.land + LEAP.again; this.found = { ...c, frames: near.slice(), leap: true }; return this.clip(this.found, () => { this.found = null; }); }
      }
      const c = this.found;
      if (!c) return null;
      if (hit !== c) c.frames.push(f);
      if (f.t < c.land + SETTLED_MS) return null;
      this.after = c.land + LEAP.again;
      return this.clip(c, () => { this.found = null; });
    } catch { return null; }
  }

  private clip(c: Contact & { frames: PoseFrame[]; leap?: boolean }, done: () => void) { done(); return this.measure(c); }

  /** Degrees away from straight side on in the last second, to ask for a turn before the jump. Null until there are enough frames. */
  get turned(): number | null {
    const last = this.finder.recent(1000);
    return last.length < 5 ? null : viewOf(last).turned;
  }

  private measure(c: Contact & { frames: PoseFrame[]; seen?: number[][]; leap?: boolean }): JumpClip | null {
    const { frames } = c, { exercise, bodyHeightCm, place } = this.set, inAir = frames.filter((f) => f.t > c.takeoff && f.t < c.land).length;
    const view = c.seen ? {} : viewOf(frames);
    const shown = c.leap ? null : liftOff(frames, c), late = shown === null ? 0 : TAKEOFF_LATE_MS;
    const takeoff = (shown ?? c.takeoff) - late, close = frames.map((x) => x.t > takeoff - 1600 + 250), again = shown === null ? null : findContact(frames.filter((_, i) => close[i]), c.seen?.filter((_, i) => close[i]), sideSeen(c.seen), takeoff), land = again && Math.abs(again.land - c.land) < 80 ? again.land : c.land;
    // Someone who sits, leans in or walks up to the camera has no legs in the picture, only guessed ones.
    const dip = middle(frames.filter((f) => f.t > takeoff - 420 && f.t < takeoff - 180).map((f) => f.t)) || takeoff - 300;
    const whole = (at: number) => { const near = frames.filter((f) => Math.abs(f.t - at) < 110); return near.filter((f) => wholeSeen(f, 1.1)).length / Math.max(1, near.length); };
    if (Math.min(whole(dip), whole(takeoff)) < 0.5) return null;
    // He landed outside the picture: the jump counts and has no distance.
    const cut = whole(land) < 0.5;
    const contact = { takeoff, land, offMs: c.leap ? c.offMs : LEFT_MS + (FRAME_SHARE * (land - takeoff)) / Math.max(1, inAir) };
    const clip = measureJump({ exercise, n: this.n + 1, frames, ...view, contact, late, bodyHeightCm, air: this.air_, place });
    if (!clip || clip.land - clip.takeoff < SHORTEST_MS || clip.takeoff <= this.from) return null;
    this.n++;
    // Slow starters begin their dip before the game says go. The game only takes what happened after that.
    const kept = clip.frames.filter((x) => x.t >= this.from);
    return { ...clip, ...(cut && { cut }), frames: kept, rep: { ...clip.rep, start: Math.max(clip.rep.start, this.from), bottom: Math.max(clip.rep.bottom, this.from), ...(cut && { distanceCm: null }) } };
  }
}
