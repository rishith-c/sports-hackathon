import type { Exercise, HeadSample, Rep, RepMetrics } from './contract';
import { angleBetween, fitAt, joint, jointAngle, sub, type Vec } from './analysis';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/**
 * Finds reps and measures them, from the camera, the AirPods or both.
 * Plain TypeScript with no browser code, because the phone runs this file too.
 */

/** Smoothing for joint angles: about one and a half camera frames each side. */
const SIGMA = 45;
/** The newest frame has nothing after it to smooth with, so reps are looked for this far behind it. */
const LAG = 50;
/** A rep is over once this much of the way back up is done and the body slows down. */
const BACK = 0.6;
/** Moving means faster than this share of the fastest moment. It keeps pauses out of the times. */
const MOVING = 0.1;
/** Longer than this at the bottom is a rest, and not a rep. */
const LONGEST = 15_000;
/** How long the AirPods are watched after a rep seems over, to find its real end. */
const SETTLE = 320;
const GRAVITY = 9.81;

const MOVES = {
  /** `drop`: how far the joint must bend, in degrees. `headDrop`: how far the head must go down, in metres. */
  pushup: { drop: 30, headDrop: 0.07 },
  squat: { drop: 30, headDrop: 0.15 },
};

/** What one camera frame says about the body. */
interface Look {
  t: number;
  /** Elbow (push-up) or knee (squat) on the side the camera sees. */
  angle: number;
  /** How far the hips are off the line from shoulder to ankle, or to the knee when someone does push-ups on their knees. */
  line: number;
  /** Shoulders above the hips: 90 is upright, 0 is lying level. */
  trunk: number;
  /** Hips above the lower ankle, as a share of the leg. */
  hips: number;
  /** Shoulders above the hands, in metres. */
  press: number;
}

interface Dip { top: number; low: number; back: number }

/** Finds each time a signal goes down by enough and comes back. */
class Dips {
  private high: { t: number; y: number } | null = null;
  private low: { t: number; y: number } | null = null;
  private began = 0;
  private fastest = 0;
  /** When the way back up was enough to count, and when it was nearly done. */
  private near = 0;
  private nearly = 0;

  constructor(private drop: number) {}

  get busy() { return this.low !== null; }
  /** Nothing before this moment is needed any more. */
  get since() { return this.high?.t ?? Infinity; }

  reset() { this.high = this.low = null; }

  push(t: number, y: number, slope: number): Dip | null {
    if (!this.high) { this.high = { t, y }; return null; }
    if (!this.low) {
      if (y >= this.high.y || t - this.high.t > 3000) this.high = { t, y };
      else if (y <= this.high.y - this.drop) { this.low = { t, y }; this.began = t; this.fastest = this.near = this.nearly = 0; }
      return null;
    }
    if (y < this.low.y) { this.low = { t, y }; this.fastest = this.near = this.nearly = 0; return null; }
    if (t - this.began > LONGEST) { this.high = { t, y }; this.low = null; return null; }
    this.fastest = Math.max(this.fastest, slope);
    const depth = this.high.y - this.low.y;
    if (y < this.low.y + BACK * depth) { this.near = this.nearly = 0; return null; }
    this.near ||= t;
    if (y > this.low.y + 0.9 * depth) this.nearly ||= t;
    // Someone can creep up the last few degrees for a long time, so that part does not hold the rep up for ever.
    if (slope > MOVING * this.fastest && !(this.nearly && t - this.nearly > 600)) return null;
    return this.finish(t, y);
  }

  /** Ends the dip now, if enough of the way back up is done. */
  finish(t: number, y: number): Dip | null {
    if (!this.high || !this.low || !this.near) return null;
    const dip = { top: this.high.t, low: this.low.t, back: t };
    this.high = { t, y };
    this.low = null;
    return dip;
  }
}

/** When a dip really starts and stops moving, and how low it goes. Between `from` and `to` it goes down once and up once. */
function shape(ts: number[], ys: number[], from: number, to: number) {
  const grid: { t: number; value: number; slope: number }[] = [];
  for (let t = from; t <= to; t += 10) grid.push({ t, ...fitAt(ts, ys, t, SIGMA) });
  const least = (a: number, b: number) => { let k = a; for (let i = a; i < b; i++) if (grid[i].value < grid[k].value) k = i; return k; };
  const low = least(0, grid.length);
  const half = (part: typeof grid, sign: number) => {
    const reach = Math.max(...part.map((g) => g.value)) - grid[low].value;
    const slow = MOVING * Math.max(...part.map((g) => sign * g.slope));
    // Start from the middle of the move and walk out to where it stops.
    // The one nearest the bottom, so a wobble before the rep is not taken for its start.
    const middle = part.map((g, i) => (Math.abs(g.value - grid[low].value - reach / 2) < reach * 0.1 ? i : -1)).filter((i) => i >= 0);
    if (!middle.length) return null;
    let a = sign < 0 ? middle[middle.length - 1] : middle[0], b = a;
    const edge = (i: number) => Math.abs(part[i].value - grid[low].value - reach / 2) > reach * 0.4;
    while (a > 0 && (!edge(a) || sign * part[a - 1].slope > slow)) a--;
    while (b < part.length - 1 && (!edge(b) || sign * part[b + 1].slope > slow)) b++;
    return { from: part[a].t, to: part[b].t };
  };
  return { low: grid[low], down: half(grid.slice(0, low + 1), -1), up: half(grid.slice(low), 1) };
}

/**
 * How the head moved up and down during a rep, worked out by adding up its acceleration twice.
 * The head ends a rep about as high as it began. That gives the sensor's error, which is taken out.
 */
function headPath(samples: HeadSample[], from: number, to: number, slack = 0) {
  const part = samples.filter((s) => s.t >= from && s.t <= to);
  if (part.length < 8 || part[0].t - from > 150 || to - part[part.length - 1].t > 150) return null;
  if (part.some((s, i) => i > 0 && s.t - part[i - 1].t > 150)) return null;
  const run = (error: number) => {
    let v = 0, h = 0;
    return part.map((s, i) => {
      if (i) {
        const dt = (s.t - part[i - 1].t) / 1000, was = v;
        v += ((s.up + part[i - 1].up) / 2 - error) * GRAVITY * dt;
        h += ((v + was) / 2) * dt;
      }
      return { t: s.t, v, h };
    });
  };
  const raw = run(0);
  const errorAt = (i: number) => (2 * raw[i].h) / (GRAVITY * ((raw[i].t - raw[0].t) / 1000) ** 2);
  // The rep really ends where the head is also still. The latest such moment is the safest one to start the next rep from.
  const still = raw.map((p, i) => (i && p.t >= to - slack ? Math.abs(p.v - (errorAt(i) * GRAVITY * (p.t - raw[0].t)) / 1000) : Infinity));
  const least = Math.min(...still);
  let end = part.length - 1;
  while (still[end] > least + 0.02) end--;
  const path = run(errorAt(end)).slice(0, end + 1);
  const bottom = path.reduce((a, b) => (b.h < a.h ? b : a));
  return { path, drop: -bottom.h, bottom: bottom.t, end: path[end].t };
}

/** Average sideways shake, and the furthest the head turned away from where it pointed when the rep began. */
function headFeel(samples: HeadSample[], from: number, to: number): Pick<RepMetrics, 'shake' | 'headTilt'> {
  const part = samples.filter((s) => s.t >= from && s.t <= to);
  if (part.length < 8) return { shake: null, headTilt: null };
  // Pitch and roll jump about when the face points at the floor. The direction of straight up does not.
  const up = (s: HeadSample) => {
    const p = (s.pitch * Math.PI) / 180, r = (s.roll * Math.PI) / 180;
    return [Math.sin(p), Math.cos(p) * Math.sin(r), Math.cos(p) * Math.cos(r)];
  };
  const first = up(part[0]);
  const least = Math.min(...part.map((s) => up(s).reduce((sum, v, k) => sum + v * first[k], 0)));
  return { shake: part.reduce((sum, s) => sum + s.side, 0) / part.length, headTilt: (Math.acos(Math.min(1, Math.max(-1, least))) * 180) / Math.PI };
}

export class RepCounter {
  private n = 0;
  private looks: Look[] = [];
  private frames: PoseFrame[] = [];
  private dips: Dips;
  /** Left side nearer the camera when positive, in metres. */
  private turned: number | null = null;
  private side: Side | 'both' = 'both';

  private head: HeadSample[] = [];
  private began = 0;
  private drift = 0;
  private speed = 0;
  private falling: number | null = null;
  private rising = 0;
  private wasZero = 0;
  /** A rep that just ended. It is measured a moment later, when the head has come to rest. */
  private ended: { from: number; to: number } | null = null;
  private waiting: Rep[] = [];
  private lastEnd = -Infinity;

  constructor(private exercise: Exercise) {
    this.dips = new Dips(exercise === 'pushup' || exercise === 'squat' ? MOVES[exercise].drop : Infinity);
  }

  /** Give it every camera frame. Returns a rep once, when it ends. */
  push(f: PoseFrame): Rep | null {
    const last = this.frames[this.frames.length - 1];
    if (last && f.t <= last.t) return this.poll(f.t);
    if (last && f.t - last.t > 1000) this.restart();
    this.frames.push(f);
    if (this.exercise === 'broadjump' || this.exercise === 'highjump') return this.jump(f.t);

    this.face(f);
    this.looks.push(this.look(f));
    const at = f.t - LAG, ts = this.looks.map((l) => l.t);
    if (at < ts[0]) return this.poll(f.t);
    const { value, slope } = fitAt(ts, this.looks.map((l) => l.angle), at, SIGMA);
    const dip = this.dips.push(at, value, slope);
    const rep = dip && this.fromCamera(dip);
    const keep = Math.min(f.t - 4000, this.dips.since - 500);
    if (this.looks[0].t < keep - 1000) this.looks = this.looks.filter((l) => l.t >= keep);
    if (this.frames[0].t < f.t - LONGEST - 5000) this.frames = this.frames.filter((g) => g.t > f.t - LONGEST);
    return rep ? this.number(rep) : this.poll(f.t);
  }

  /** Call it when a film or a set is over. It returns a last rep that was still slowing down at the top. */
  finish(): Rep | null {
    const last = this.looks[this.looks.length - 1];
    const dip = last && this.dips.finish(last.t, last.angle);
    const rep = dip && this.fromCamera(dip);
    return rep ? this.number(rep) : null;
  }

  /** Give it every AirPods reading. A rep that only the AirPods felt comes out of the next `push` or `poll`. */
  pushHead(s: HeadSample): void {
    const last = this.head[this.head.length - 1];
    if (last && s.t <= last.t) return;
    this.head.push(s);
    if (this.head[0].t < s.t - LONGEST - 5000) this.head = this.head.filter((h) => h.t > s.t - LONGEST);
    if (this.exercise !== 'pushup' && this.exercise !== 'squat') return;
    const dt = last ? (s.t - last.t) / 1000 : 0;
    if (!last || dt > 0.3) { this.drift = 0; this.speed = 0; this.falling = this.ended = null; this.rising = 0; this.wasZero = this.began = s.t; return; }

    // Add up acceleration to get speed. The slow average is the sensor's own error, and a slow leak stops what is left from growing.
    this.drift += (s.up - this.drift) * dt * Math.max(1 / 4, 1000 / (s.t - this.began));
    const before = this.speed;
    this.speed += (s.up - this.drift) * GRAVITY * dt - (this.speed * dt) / 2;
    const enough = 0.08;
    if (this.falling === null || !this.rising) {
      if (before >= 0 && this.speed < 0) this.wasZero = s.t;
      if (this.falling === null && this.speed < -enough) this.falling = this.wasZero;
      if (this.falling !== null && this.speed > enough) this.rising = s.t;
    } else if (this.speed < enough / 4) {
      this.ended = { from: this.falling, to: s.t };
      this.falling = null; this.rising = 0; this.wasZero = s.t;
    }
    if (this.ended && s.t >= this.ended.to + SETTLE) {
      const end = this.fromHead(this.ended.from, s.t);
      this.wasZero = Math.max(this.wasZero, end);
      if (this.falling !== null) this.falling = Math.max(this.falling, end);
      this.ended = null;
    }
    if (this.falling !== null && s.t - this.falling > LONGEST) this.falling = null;
  }

  /** Reps that only the AirPods felt. Call it with the time now when the camera sees nobody, since `push` is not called then. */
  poll(now: number): Rep | null {
    const first = this.waiting[0];
    if (!first) return null;
    // While the camera is in the middle of the same rep, let it finish and measure.
    const newest = this.frames[this.frames.length - 1]?.t ?? -Infinity;
    if (this.dips.busy && now - newest < 500 && now - first.end < 1500) return null;
    this.waiting.shift();
    if (first.start < this.lastEnd - 200 || this.watched(first.start, first.end)) return this.poll(now);
    return this.number(first);
  }

  private restart() {
    this.dips.reset();
    this.frames = []; this.looks = [];
    this.turned = null;
  }

  private number(rep: Rep): Rep {
    this.lastEnd = rep.end;
    return { ...rep, n: ++this.n };
  }

  /** True when the camera saw the body the whole time. Then a head that moved without a rep is only a nod. */
  private watched(from: number, to: number) {
    const seen = [from, ...this.frames.filter((f) => f.t > from && f.t < to).map((f) => f.t), to];
    return seen.every((t, i) => !i || t - seen[i - 1] < 400);
  }

  /** Works out which side is toward the camera. The far arm and leg are hidden, so their joints are guesses. */
  private face(f: PoseFrame) {
    const z = (i: number) => joint(f, i)[2];
    const now = (z(J.leftShoulder) - z(J.rightShoulder) + z(J.leftHip) - z(J.rightHip)) / 2;
    this.turned = this.turned === null ? now : this.turned + (now - this.turned) * 0.1;
    const want = Math.abs(this.turned) < 0.05 ? 'both' : Math.abs(this.turned) > 0.09 ? (this.turned > 0 ? 'left' : 'right') : null;
    if (!want || want === this.side) return;
    this.side = want;
    this.looks = this.frames.slice(0, -1).filter((g) => g.t >= (this.looks[0]?.t ?? Infinity)).map((g) => this.look(g));
  }

  private look(f: PoseFrame): Look {
    const sides = (this.side === 'both' ? (['left', 'right'] as const) : [this.side]).map((s) => sideJoints(s));
    const mean = (of: (s: ReturnType<typeof sideJoints>) => number) => sides.reduce((sum, s) => sum + of(s), 0) / sides.length;
    const y = (i: number) => joint(f, i)[1];
    // Shoulders are wider than hips, which would look like a bend. Leaving out the direction across the body fixes that.
    const across = sub(joint(f, J.leftShoulder), joint(f, J.rightShoulder)).map((v, k) => v + joint(f, J.leftHip)[k] - joint(f, J.rightHip)[k]);
    const size = across.reduce((sum, v) => sum + v * v, 0) || 1;
    const flat = (v: Vec) => { const d = v.reduce((sum, c, k) => sum + c * across[k], 0) / size; return v.map((c, k) => c - d * across[k]) as Vec; };
    const length = (a: number, b: number) => Math.hypot(...joint(f, a).map((v, k) => v - joint(f, b)[k]));
    return {
      t: f.t,
      angle: mean((s) => (this.exercise === 'pushup' ? jointAngle(f, s.shoulder, s.elbow, s.wrist) : jointAngle(f, s.hip, s.knee, s.ankle))),
      line: mean((s) => 180 - angleBetween(flat(sub(joint(f, s.shoulder), joint(f, s.hip))), flat(sub(joint(f, y(s.ankle) > y(s.knee) + 0.15 ? s.knee : s.ankle), joint(f, s.hip))))),
      trunk: mean((s) => (Math.asin((y(s.shoulder) - y(s.hip)) / (length(s.shoulder, s.hip) || 1)) * 180) / Math.PI),
      hips: mean((s) => (y(s.hip) - Math.min(y(J.leftAnkle), y(J.rightAnkle))) / (length(s.hip, s.knee) + length(s.knee, s.ankle) || 1)),
      press: mean((s) => y(s.shoulder) - y(s.wrist)),
    };
  }

  private fromCamera(dip: Dip): Rep | null {
    const ts = this.looks.map((l) => l.t);
    const { low, down, up } = shape(ts, this.looks.map((l) => l.angle), dip.top, dip.back);
    if (!down || !up) return null;
    const at = (key: 'line' | 'trunk' | 'hips' | 'press', t: number) => fitAt(ts, this.looks.map((l) => l[key]), t, SIGMA).value;
    let line = 0;
    for (let t = down.from; t <= up.to; t += 20) line = Math.max(line, at('line', t));
    if (this.exercise === 'pushup') {
      // On the hands, level and fairly straight the whole way. This leaves out getting down to the floor and standing up.
      if (line > 45 || [down.from, low.t].some((t) => Math.abs(at('trunk', t)) > 45) || at('press', down.from) < 0.1) return null;
    } else if (at('trunk', low.t) < 35 || at('hips', down.from) - at('hips', low.t) < 0.05) return null;

    const path = headPath(this.head, down.from - 60, up.to + 60);
    const felt = path !== null && path.drop > MOVES[this.exercise as 'pushup' | 'squat'].headDrop * 0.6;
    return {
      n: 0, start: down.from, bottom: (down.to + up.from) / 2, end: up.to, seenBy: felt ? 'both' : 'camera',
      lowAngle: low.value, lineOff: this.exercise === 'pushup' ? line : null,
      downMs: down.to - down.from, upMs: up.to - up.from,
      ...headFeel(this.head, down.from, up.to),
    };
  }

  /** Measures a rep the AirPods felt, and says when it really ended. */
  private fromHead(from: number, to: number): number {
    const path = headPath(this.head, from, to, SETTLE);
    if (!path || path.drop < MOVES[this.exercise as 'pushup' | 'squat'].headDrop) return path?.end ?? to;
    const { bottom } = path;
    const span = (sign: number) => {
      const half = path.path.filter((p) => (sign < 0 ? p.t <= bottom : p.t >= bottom));
      const fastest = half.reduce((x, y) => (sign * y.v > sign * x.v ? y : x));
      if (sign * fastest.v <= 0) return null;
      let a = half.indexOf(fastest), b = a;
      while (a > 0 && sign * half[a - 1].v > MOVING * sign * fastest.v) a--;
      while (b < half.length - 1 && sign * half[b + 1].v > MOVING * sign * fastest.v) b++;
      return { from: half[a].t, to: half[b].t };
    };
    const down = span(-1), up = span(1);
    if (!down || !up) return path.end;
    this.waiting.push({
      n: 0, start: down.from, bottom, end: up.to, seenBy: 'airpods', lowAngle: null, lineOff: null,
      downMs: down.to - down.from, upMs: up.to - up.from, ...headFeel(this.head, down.from, up.to),
    });
    return path.end;
  }

  /**
   * A simple jump, from how long the feet are off the floor. jump.ts is for the careful measuring of a filmed one.
   * What this one does not measure stays null.
   */
  private jump(now: number): Rep | null {
    if (this.frames[0].t < now - 10_000) this.frames = this.frames.filter((f) => f.t > now - 5000);
    const all = this.frames;
    let landed = all.length;
    while (landed > 0 && !(all[landed - 1].footHeight > 0)) landed--;
    // Wait a little after landing, so the softest point of the landing is in.
    if (!landed || landed >= all.length || now - all[landed].t < 400) return null;
    let off = landed - 1;
    while (off > 0 && all[off - 1].footHeight > 0) off--;
    const drop = () => { this.frames = all.slice(landed); return null; };
    if (!off) return drop();
    const takeoff = (all[off - 1].t + all[off].t) / 2, land = (all[landed - 1].t + all[landed].t) / 2, flightMs = land - takeoff;
    if (flightMs < 150 || flightMs > 1100) return drop();
    // Someone who is in the air this long rises this high, hips and all. Planted feet can seem to lift by up to 8 cm in real videos.
    const height = (GRAVITY * (flightMs / 1000) ** 2) / 8, rose = Math.max(...all.slice(off, landed).map((f) => f.footHeight));
    const hips = all.slice(off - 1, landed).map((f) => (joint(f, J.leftHip)[1] + joint(f, J.rightHip)[1]) / 2);
    if (rose < Math.max(0.1, height * 0.6) || rose > height * 2 + 0.05 || Math.max(...hips) - hips[0] < height * 0.4) return drop();

    this.face(all[off]);
    const knees = (from: number, to: number) => all.filter((f) => f.t >= from && f.t <= to).map((f) => ({ t: f.t, angle: this.look(f).angle }));
    const before = knees(takeoff - 1200, takeoff), after = knees(land, now);
    const low = before.reduce((a, b) => (b.angle < a.angle ? b : a));
    const stand = before.filter((k) => k.t <= low.t).reduce((a, b) => (b.angle > a.angle - 3 ? b : a));
    drop();
    return this.number({
      n: 0, start: stand.t, bottom: low.t, end: now, seenBy: 'camera', lowAngle: low.angle, lineOff: null,
      downMs: low.t - stand.t, upMs: takeoff - low.t, shake: null, headTilt: null,
      heightCm: height * 100, distanceCm: null, flightMs,
      extendAngle: Math.max(...knees(low.t, takeoff + 60).map((k) => k.angle)), armSwing: null, takeoffAngle: null,
      landAngle: Math.min(...after.map((k) => k.angle)), impact: null,
    });
  }
}
