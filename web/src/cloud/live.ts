import { J, type PoseFrame } from '../types';

/**
 * The player's body on the screen while they move: tracked frames go in at about 30 a second and late, a smooth body comes
 * out as often as the screen draws. Only for the picture. Jumps are measured in jump.ts, from the raw frames.
 *
 * The body is kept as directions of its bones and rebuilt with bones of one length, so nothing can stretch. Each direction
 * is steadied when it is slow and followed when it is quick, then moved on to the present by its own speed. Feet that stand
 * are held to the floor, and the legs reach for them.
 */

type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V, or: V = [0, 1, 0]): V => { const n = size(a); return n > 1e-6 ? [a[0] / n, a[1] / n, a[2] / n] : or; };
const mix = (a: V, b: V, u: number): V => add(a, sub(b, a), u);
/** What is left of a when its part along the unit b is taken out. */
const across = (a: V, b: V): V => add(a, b, -dot(a, b));
const angle = (a: V, b: V) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
const step = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
const toward = (dt: number, ms: number) => 1 - Math.exp(-dt / ms);
/** b, but no further than `most` from a. Both are units. */
const within = (a: V, b: V, most: number): V => {
  const w = angle(a, b);
  return w <= most ? b : add([a[0] * Math.cos(most), a[1] * Math.cos(most), a[2] * Math.cos(most)], unit(across(b, a), unit(cross(a, [0.3, 0.5, 0.8]))), Math.sin(most));
};

// The directions, by place in the list. An arm or leg is LIMB + 7 for the right side.
const SPINE = 0, HIPS = 1, CHEST = 2, NECK = 3, EARS = 4, LOOK = 5, LIMB = 6, UPPER = 0, FORE = 1, HAND = 2, PALM = 3, THIGH = 4, SHIN = 5, FOOT = 6;
const AIMS = 20, PINKY = [17, 18];
const SIDES = [
  { sh: J.leftShoulder, el: J.leftElbow, wr: J.leftWrist, ix: J.leftIndex, hip: J.leftHip, kn: J.leftKnee, an: J.leftAnkle, he: J.leftHeel, to: J.leftFoot },
  { sh: J.rightShoulder, el: J.rightElbow, wr: J.rightWrist, ix: J.rightIndex, hip: J.rightHip, kn: J.rightKnee, an: J.rightAnkle, he: J.rightHeel, to: J.rightFoot },
];

/** Lengths in metres. The first guess is a person of 1.75 m, and the player's own come in within a second. */
const FIRST = { spine: 0.49, hips: 0.23, chest: 0.34, neck: 0.22, ears: 0.15, look: 0.13, upper: 0.26, fore: 0.24, hand: 0.09, palm: 0.06, thigh: 0.4, shin: 0.38, foot: 0.2, heelBack: 0.05, ankleUp: 0.07 };
type Lengths = typeof FIRST;

/** Longer than this without a frame and the player is gone, so the made-up movement may take over. */
const GONE_MS = 700;
/** After a hole of this length the body is somewhere else, and it is faded to over FADE_MS. */
const HOLE_MS = 220, FADE_MS = 250;
/** Frames that cannot follow from the ones before are left out, but not for longer than this. */
const PATIENCE = 4;
/** No look further ahead than this, however late the frames are. */
const AHEAD_MS = 130;
const G = 9.81;

/** All times in milliseconds. `least`: the smallest trembling a tracker has, for directions and for places in metres. */
export const TUNE = {
  /** At rest the shown value is an average over this long. */
  calm: 250,
  /** From this many tremblings away from that average it is movement, and from the second on only movement. */
  from: 1.8, to: 7,
  /** How much older frames count for the speed: each one this share of the next. */
  older: 0.2,
  /** How fast a wrong look ahead is put right, and how much of the delay is made up for. */
  mend: 35, lead: 0.4,
  /** How strongly the look ahead slows down with a movement that slows down. */
  brake: 0.8,
  /** The tracker itself is late by about this much, on top of the delay that is measured. */
  extra: 15,
  least: { aim: 0.004, place: 0.0015 },
};

/** Numbers that belong together. At rest an average, in movement a line through the last frames, looked ahead along. */
class Steady {
  x: number[]; v: number[]; private a: number[]; private mean: number[]; private raw: { z: number[]; dt: number }[] = []; private rough: number[] = []; private still: number[] = [];
  constructor(x: number[], private least: number) { this.x = [...x]; this.mean = [...x]; this.v = x.map(() => 0); this.a = x.map(() => 0); this.raw = [{ z: x, dt: 1 }]; }

  push(z: number[], dt: number) {
    const n = z.length, raw = this.raw, two = raw.length > 1;
    // Trembling is what turns back at once. The tracker evens part of it out, so the distance from the average counts too.
    // The calmest third of the last seconds shows both without the movement.
    const calmest = (v: number[], add: number) => { v.push(add); if (v.length > 60) v.shift(); return v.length > 5 ? [...v].sort((p, q) => p - q)[Math.floor(v.length / 3)] : 0; };
    const [p, q] = raw.slice(-2), quick = two ? calmest(this.rough, Math.hypot(...z.map((v, i) => v - 2 * q.z[i] + p.z[i])) / 2.45) : 0;
    const noise = Math.max(this.least, quick, Math.min(1.8 * quick, calmest(this.still, Math.hypot(...z.map((v, i) => v - this.mean[i])))));
    raw.push({ z, dt }); if (raw.length > 4) raw.shift();

    // A line through the last four frames, the newest counting most.
    let s0 = 0, s1 = 0, s2 = 0, t = 0, w = 1;
    const y0 = new Array<number>(n).fill(0), y1 = new Array<number>(n).fill(0);
    for (let k = raw.length - 1; k >= 0; k--) { s0 += w; s1 += w * t; s2 += w * t * t; for (let i = 0; i < n; i++) { y0[i] += w * raw[k].z[i]; y1[i] += w * t * raw[k].z[i]; } t -= raw[k].dt; w *= TUNE.older; }
    const d = s0 * s2 - s1 * s1, line = y0.map((v, i) => (v * s2 - y1[i] * s1) / d), speed = y0.map((v, i) => (y1[i] * s0 - v * s1) / d);

    const go = step((Math.max(Math.hypot(...z.map((v, i) => v - this.mean[i])), Math.hypot(...speed) * 0.1) / noise - TUNE.from) / (TUNE.to - TUNE.from));
    const k = go + (1 - go) * toward(dt * 1000, TUNE.calm);
    for (let i = 0; i < n; i++) {
      const v = speed[i] * go;
      this.a[i] = this.a[i] * 0.4 + 0.6 * ((v - this.v[i]) / dt); this.v[i] = v;
      this.mean[i] += k * (line[i] - this.mean[i]); this.x[i] = this.mean[i];
    }
  }

  /** What it will be this many seconds after the last frame. A movement that slows down comes to rest, it does not turn back. */
  at(ahead: number, out: number[], from: number) {
    const v = Math.hypot(...this.v), slow = v > 1e-6 ? Math.max(0, -this.v.reduce((s, q, i) => s + q * this.a[i], 0) / v) * TUNE.brake : 0;
    const t = Math.min(ahead * TUNE.lead, slow > 0 ? v / slow : Infinity), far = t - (v > 1e-6 ? (slow / v / 2) * t * t : 0);
    for (let i = 0; i < this.x.length; i++) out[from + i] = this.x[i] + this.v[i] * far;
  }
}

/** A hand that rests on the floor. `off` is how far it is shown from where the tracking puts it. */
interface Rest { on: boolean; x: number; z: number; off: V; last: V | null; speed: number }
const rest = (): Rest => ({ on: false, x: 0, z: 0, off: [0, 0, 0], last: null, speed: 0 });
/** A foot, and its print on the floor from the tracked frames: the heel, and the way it points. `hold`: how firmly the print is kept. */
interface Foot { on: boolean; n: number; x: number; z: number; way: V; heel: V | null; toe: V; speed: number; loose: number; hold: number; off: V }
const foot = (): Foot => ({ on: false, n: 0, x: 0, z: 0, way: [1, 0, 0], heel: null, toe: [0, 0, 0], speed: 0, loose: 0, hold: 0, off: [0, 0, 0] });
interface Leg { hip: V; knee: V; ankle: V; foot: V; heel: V; toe: V; shin: V }

export class Live {
  private aims: Steady[] = [];
  private place!: Steady;
  /** Height of the hips and its speed. In the air only gravity changes them. */
  private hips = { y: 0, v: 0, n: 0, raw: 0 };
  private seen = -Infinity;
  private flying = false; private lifted = false;
  private odd = 0;
  private swapped = 0;
  private miss = new Array<number>(4).fill(0);
  private long: Lengths = { ...FIRST };
  private kept: number[][] = []; private count = 0;
  /** What the screen showed more than the newest guess, dying out: `fix` after each frame, `fade` after a hole. */
  private fix: number[] | null = null; private fixAt = 0;
  private fade: number[] | null = null; private fadeAt = 0;
  private feet = [foot(), foot()];
  private hands = [rest(), rest()];
  /** How far the body stands in front of where the tracking puts it, which always calls the hips zero: newest and shown. */
  private deep = 0; private deepNow = 0; private drop = 0;
  private drawn = -Infinity;

  /** A tracked frame, and the time it came in. Both on the clock of the page. */
  push(f: PoseFrame, at: number): void {
    if (f.joints.length < 99 || !(f.t > this.seen) || f.joints.some((v) => !Number.isFinite(v))) return;
    const gap = f.t - this.seen, first = !this.aims.length || at - this.seen > GONE_MS + HOLE_MS;
    let p = read(f);
    const back = !first && gap > HOLE_MS;
    if (!first && !back) {
      const now = this.guess(gap / 1000), aim = (a: number[], i: number) => unit(a.slice(i * 3, i * 3 + 3) as V);
      // The tracker sometimes calls left right, for the whole body or only for the legs.
      const turned = (q: Body) => dot(q.aims[HIPS], aim(now, HIPS)) + dot(q.aims[CHEST], aim(now, CHEST));
      if (turned(p) < -0.8 && this.swapped < 15) { p = read(swap(f, true)); this.swapped++; } else this.swapped = 0;
      const legs = (q: Body) => [0, 7].reduce((s, l) => s + angle(q.aims[LIMB + l + THIGH], aim(now, LIMB + l + THIGH)) + angle(q.aims[LIMB + l + SHIN], aim(now, LIMB + l + SHIN)), 0);
      const other = read(swap({ ...f, joints: join(p.src) }, false));
      if (legs(p) > 1.2 && legs(other) < legs(p) * 0.45) p = { ...other, aims: other.aims.map((v, i) => (i === HIPS ? p.aims[HIPS] : v)) };
      const wrong = angle(p.aims[SPINE], aim(now, SPINE)) > 1.2 || Math.abs(p.at[0] - now[AIMS * 3]) > 0.6 || (this.kept.length > 15 && p.bones < 0.6 * (this.long.spine + this.long.thigh + this.long.shin));
      if (wrong && this.odd < PATIENCE) { this.odd++; return; }
      if (wrong) return this.begin(f, p, at);
      this.odd = 0;
    }
    if (first || back) return this.begin(f, p, at);

    const before = this.guess((at - this.seen) / 1000);
    if (this.fix) { const k = Math.exp(-(at - this.fixAt) / TUNE.mend); this.fix.forEach((v, i) => { before[i] += v * k; }); }
    const dt = gap / 1000, aims = this.hidden(p, dt);
    aims.forEach((v, i) => this.aims[i].push(v, dt));
    this.place.push([p.at[0], p.at[2]], dt);
    this.climb(f.footHeight, p, dt);
    this.seen = f.t;
    this.learn(p);
    this.plant(f.footHeight, p, dt);
    const after = this.guess((at - f.t) / 1000);
    this.fix = before.map((v, i) => v - after[i]); this.fixAt = at;
  }

  /** The body to draw at this moment. Null when no player has been seen for a while. */
  now(at: number): PoseFrame | null {
    if (!this.aims.length || at - this.seen > GONE_MS) { this.drawn = -Infinity; return null; }
    const dt = this.drawn > 0 ? Math.min(100, Math.max(0, at - this.drawn)) : 0, fresh = this.drawn < 0;
    this.drawn = at;
    return this.build(this.shown(at), at, dt, fresh);
  }

  /** Starts again from this frame. What is on the screen now fades into it. */
  private begin(f: PoseFrame, p: Body, at: number) {
    const was = this.aims.length && at - this.seen <= GONE_MS ? this.shown(at) : null;
    this.aims = p.aims.map((v) => new Steady(v, TUNE.least.aim));
    this.place = new Steady([p.at[0], p.at[2]], TUNE.least.place);
    this.seen = f.t; this.odd = this.swapped = 0; this.fix = null; this.fade = null; this.miss.fill(0);
    this.learn(p);
    { const y = f.footHeight - this.low(p.aims); this.hips = { y, v: 0, n: 0, raw: y }; } this.flying = this.lifted = f.footHeight > 0.03;
    if (was) { const is = this.guess((at - f.t) / 1000); this.fade = was.map((v, i) => v - is[i]); this.fadeAt = at; } else { this.feet = [foot(), foot()]; this.hands = [rest(), rest()]; this.deep = this.deepNow = this.drop = 0; }
  }

  /** Follows the hips up and down, with bones of the player's length. In the air every frame makes the arc more certain. */
  private climb(foot: number, p: Body, dt: number) {
    const h = this.hips, y = foot - this.low(p.aims), up = foot > 0.03, fly = this.flying ? up : foot > 0.08 || (up && this.lifted), g = fly ? G : 0;
    this.lifted = up;
    h.n = fly === this.flying ? h.n + 1 : 1; this.flying = fly;
    // The arc starts with the speed between the last frame on the floor and the first one off it.
    if (fly && h.n === 1) { h.v = (y - h.raw) / dt - (g * dt) / 2; h.y = h.raw = y; return; }
    h.raw = y;
    const off = y - (h.y + h.v * dt - (g / 2) * dt * dt), a = Math.max(fly ? 0.4 : 0.7, 1 / h.n), b = Math.max(fly ? 0.25 : 0.6, 1 / h.n);
    h.y += h.v * dt - (g / 2) * dt * dt + a * off; h.v += (b * off) / dt - g * dt;
  }

  /** Finds the prints of the feet that stand, in the tracked frames, where a standing foot really is in one place. */
  private plant(high: number, p: Body, dt: number) {
    let back = 0, held = 0;
    SIDES.forEach((q, i) => {
      const r = this.feet[i], k = toward(dt * 1000, 60), L = this.long.foot, was = r.heel, heel = was ? mix(was, p.src[q.he], k) : p.src[q.he], toe = was ? mix(r.toe, p.src[q.to], k) : p.src[q.to];
      const moved = was ? Math.min(Math.hypot(heel[0] - was[0], heel[2] - was[2]), Math.hypot(toe[0] - r.toe[0], toe[2] - r.toe[2])) / dt : 0;
      r.heel = heel; r.toe = toe; r.speed += k * (moved - r.speed);
      const u = tread(heel, toe), at = mix(heel, toe, u), aim = unit([toe[0] - heel[0], 0, toe[2] - heel[2]], r.way), x = at[0] - aim[0] * u * L, z = at[2] - aim[2] * u * L;
      // One trembling frame lifts no foot. Two in a row do.
      const off = Math.abs(u < 0.5 ? heel[0] - r.x : toe[0] - r.x - r.way[0] * L), gone = high > 0.03 || at[1] > 0.09 || (r.on && off > 0.07);
      r.loose = gone ? r.loose + 1 : 0;
      if (high > 0.08 || r.loose > 1) r.on = false;
      else if (!r.on && !gone && r.speed < 0.35) { r.on = true; r.n = 0; r.way = aim; r.x = x; r.z = z + this.deep; }
      if (!r.on) return;
      const more = Math.max(1 / ++r.n, 0.01);
      r.x += more * (x - r.x); if (Math.hypot(toe[0] - heel[0], toe[2] - heel[2]) > 0.08) r.way = unit(mix(r.way, aim, more), aim);
      back += r.z - z; held++;
    });
    // The camera cannot tell how deep in the room the hips are, so they follow from the feet that stand.
    if (held) this.deep = back / held; else this.deep *= 1 - toward(dt * 1000, 500);
  }

  /** The directions this many seconds after the last frame. */
  private turned(ahead: number, out: number[] = new Array<number>(AIMS * 3 + 3)) {
    this.aims.forEach((a, i) => a.at(ahead, out, i * 3));
    return out;
  }

  /** The same, then x, z and the height of the lowest foot. */
  private guess(ahead: number): number[] {
    const s = Math.max(0, ahead) + (ahead > 0.04 ? TUNE.extra / 1000 : 0), near = Math.min(AHEAD_MS / 1000, s), out = this.turned(near), i = AIMS * 3;
    this.place.at(near, out, i);
    // In the air gravity is known, so also a player who is lost up there comes down.
    out[i + 2] = this.flying ? Math.max(0, this.hips.y + this.hips.v * s - (G / 2) * s * s + this.low(aimsOf(out))) : 0;
    return out;
  }

  /** How far the lowest foot is under the hips, as a negative height. */
  private low(aims: V[]) { return Math.min(...this.legs(aims, [0, 0, 0]).flatMap((g) => [g.heel[1], g.toe[1]])); }

  /** Both legs from the hips down, folded only the way legs fold. */
  private legs(aims: V[], root: V, lay?: (i: number, foot: V) => V): Leg[] {
    const L = this.long, spine = aims[SPINE], hipX = unit(across(aims[HIPS], spine), [0, 0, 1]), front = unit(cross(hipX, spine));
    return SIDES.map((_, i) => {
      const at = LIMB + i * 7, hip = add(root, hipX, (i ? -0.5 : 0.5) * L.hips), shin = bend(aims[at + THIGH], aims[at + SHIN], hipX, 0.5);
      const knee = add(hip, aims[at + THIGH], L.thigh), ankle = add(knee, shin, L.shin), foot = lay ? lay(i, within(front, aims[at + FOOT], 1.9)) : within(front, aims[at + FOOT], 1.9);
      const up = unit(add(across([-shin[0], -shin[1], -shin[2]], foot), cross(foot, hipX), 0.35)), heel = add(add(ankle, foot, -L.heelBack), up, -L.ankleUp);
      return { hip, knee, ankle, foot, heel, toe: add(heel, foot, L.foot), shin };
    });
  }

  private shown(at: number): number[] {
    const out = this.guess((at - this.seen) / 1000);
    if (this.fix) { const k = Math.exp(-(at - this.fixAt) / TUNE.mend); this.fix.forEach((v, i) => { out[i] += v * k; }); }
    if (this.fade) { const k = 1 - step((at - this.fadeAt) / FADE_MS); if (k <= 0) this.fade = null; else this.fade.forEach((v, i) => { out[i] += v * k; }); }
    return out;
  }

  /** From the side the far arm and leg are guesses of the tracker. When a guess flies about, the near side is copied. */
  private hidden(p: Body, dt: number): V[] {
    const { aims } = p, z = aims[CHEST][2], far = z > 0 ? 7 : 0, side = step((Math.abs(z) - 0.7) / 0.2), out = [...aims], now = this.turned(dt);
    for (const [k, parts] of [[0, [UPPER, FORE]], [2, [THIGH, SHIN]]] as const) for (const l of [0, 7]) {
      const m = parts.reduce<number>((s, q) => s + angle(aims[LIMB + l + q], unit(now.slice((LIMB + l + q) * 3, (LIMB + l + q) * 3 + 3) as V)), 0) / 2, i = k + l / 7;
      this.miss[i] += toward(dt * 1000, 250) * (m - this.miss[i]);
    }
    if (side <= 0) return out;
    const axis = unit(aims[HIPS]), mirror = (v: V) => unit(add(v, axis, -2 * dot(v, axis)));
    for (const [k, parts, most] of [[0, [UPPER, FORE, HAND, PALM], 1.3], [2, [THIGH, SHIN, FOOT], 1.75]] as const) {
      const wild = side * step((this.miss[k + far / 7] - this.miss[k + (7 - far) / 7] - 0.1) / 0.25);
      for (const q of parts) {
        const near = mirror(aims[LIMB + (7 - far) + q]), i = LIMB + far + q;
        out[i] = unit(mix(aims[i], within(near, aims[i], most), side));
        if (wild > 0) out[i] = unit(mix(out[i], near, wild), near);
      }
    }
    return out;
  }

  /** The player's own bone lengths: one size for the body, and each bone's share of it. Quick at first, then hardly at all. */
  private learn(p: Body) {
    this.kept.push([p.bones, ...p.lengths]);
    if (this.kept.length > 150) this.kept.shift();
    const n = this.kept.length, k = n < 30 ? 0.2 : n < 90 ? 0.06 : 0.1;
    if (n >= 90 && this.count++ % 10) return;
    const whole = FIRST.spine + FIRST.thigh + FIRST.shin, rank = (v: number[], u: number) => v.sort((a, b) => a - b)[Math.floor(v.length * u)];
    const tall = Math.min(1.35, Math.max(0.6, rank(this.kept.map((q) => q[0]), 0.7) / whole));
    (Object.keys(FIRST) as (keyof Lengths)[]).forEach((name, i) => {
      const own = rank(this.kept.map((q) => (q[i + 1] / q[0]) * whole), 0.5) / FIRST[name];
      this.long[name] += (FIRST[name] * tall * Math.min(1.25, Math.max(0.8, own)) - this.long[name]) * (n === 1 ? 1 : k);
    });
  }

  private build(s: number[], t: number, dt: number, fresh: boolean): PoseFrame {
    const L = this.long, aims = aimsOf(s), aim = (i: number) => aims[i];
    const spine = aim(SPINE), hipX = unit(across(aim(HIPS), spine), [0, 0, 1]);
    // Shoulders turn against the hips, but not more than a spine can.
    const chestX = within(hipX, unit(across(aim(CHEST), spine), hipX), 1.0), front = unit(cross(hipX, spine)), face = unit(cross(chestX, spine));
    this.deepNow += (this.deep - this.deepNow) * (fresh ? 1 : toward(dt, 50));
    const root: V = [s[AIMS * 3], 0, s[AIMS * 3 + 1] + this.deepNow], high = Math.max(0, s[AIMS * 3 + 2]);

    // A foot on the floor lies flat unless it is clearly tipped, and keeps pointing where it pointed.
    const legs = this.legs(aims, root, (i, foot) => {
      const r = this.feet[i], tip = foot[1] * (1 - r.hold * (1 - step((Math.abs(foot[1]) - 0.15) / 0.25)));
      const way = unit(mix(unit([foot[0], 0, foot[2]], r.way), r.way, r.hold), r.way), flat = Math.sqrt(Math.max(0, 1 - tip * tip));
      return Math.abs(foot[1]) > 0.95 ? foot : [way[0] * flat, tip, way[2] * flat];
    });
    const shift = (v: V) => { for (const g of legs) for (const k of ['hip', 'knee', 'ankle', 'heel', 'toe'] as const) g[k] = add(g[k], v); };
    root[1] = high - Math.min(...legs.flatMap((g) => [g.heel[1], g.toe[1]]));
    shift([0, root[1], 0]);

    // Feet that stand are drawn on their prints. They stand on the heel, on the toes, or on all of the sole.
    let sink = 0;
    legs.forEach((g, i) => {
      const r = this.feet[i], u = tread(g.heel, g.toe), at = mix(g.heel, g.toe, u), on = r.on && high < 0.03;
      r.hold += ((on ? 1 : 0) - r.hold) * (fresh ? 1 : toward(dt, 60));
      r.off = on ? [(r.x + r.way[0] * u * L.foot - at[0]) * r.hold, -at[1] * r.hold, (r.z + r.way[2] * u * L.foot - at[2]) * r.hold] : mix(r.off, [0, 0, 0], toward(dt, 60));
    });
    // What both feet are moved by, the whole body moves by, so the legs keep their shape.
    const [f, g] = this.feet, both = [0, 1, 2].map((c) => (c !== 1 && f.off[c] * g.off[c] > 0 ? Math.sign(f.off[c]) * Math.min(Math.abs(f.off[c]), Math.abs(g.off[c])) : 0)) as V;
    root[0] += both[0]; root[2] += both[2]; for (const q of legs) { q.hip = add(q.hip, both); q.knee = add(q.knee, both); }
    const aimed = legs.map((g, i) => {
      const r = this.feet[i];
      const an = add(g.ankle, r.off), under = Math.min(g.heel[1], g.toe[1]) + r.off[1];
      if (under < 0) an[1] -= under;
      const reach = (L.thigh + L.shin) * 0.998, flat = Math.hypot(an[0] - g.hip[0], an[2] - g.hip[2]);
      if (r.on) sink = Math.max(sink, g.hip[1] - an[1] - Math.sqrt(Math.max(0.04, reach * reach - flat * flat)));
      return an;
    });
    this.drop += (sink - this.drop) * (fresh ? 1 : toward(dt, 30));
    root[1] -= this.drop;
    legs.forEach((g, i) => {
      g.hip[1] -= this.drop; g.knee[1] -= this.drop;
      const was = g.ankle;
      [g.knee, g.ankle] = reachFor(g.hip, aimed[i], g.knee, L.thigh, L.shin, front, 1.05);
      const by = sub(g.ankle, was);
      g.heel = add(g.heel, by); g.toe = add(g.toe, by);
    });

    const chest = add(root, spine, L.spine), lying = 1 - step((Math.abs(spine[1]) - 0.45) / 0.15);
    const arms = SIDES.map((_, i) => {
      const at = LIMB + i * 7, sh = add(chest, chestX, (i ? -0.5 : 0.5) * L.chest), upper = aim(at + UPPER), side = Math.abs(dot(upper, chestX));
      // Which way an elbow folds depends on where the arm points.
      const hinge = unit(add(add([0, 0, 0], chestX, side - 1), spine, (i ? 1 : -1) * side)), fore = bend(upper, aim(at + FORE), hinge, -0.3);
      let el = add(sh, upper, L.upper), wr = add(el, fore, L.fore);
      const r = this.hands[i], was = r.last;
      r.speed += toward(dt, 60) * ((was && dt > 0 && !fresh ? Math.hypot(wr[0] - was[0], wr[2] - was[2]) / (dt / 1000) : 0) - r.speed);
      r.last = [...wr];
      if (r.on && (lying < 0.5 || wr[1] > 0.22 || (Math.hypot(wr[0] - r.x, wr[2] - r.z) > 0.15 && r.speed > 0.5))) r.on = false;
      else if (!r.on && lying > 0.8 && wr[1] < 0.16 && (fresh || r.speed < 0.35)) { r.on = true; r.x = wr[0] + r.off[0]; r.z = wr[2] + r.off[2]; }
      this.hold(r, wr, [0, 0.04, 0], dt);
      if (size(r.off) > 1e-4) [el, wr] = reachFor(sh, add(wr, r.off), el, L.upper, L.fore, [-spine[0], -spine[1], -spine[2]]);
      const along = unit(sub(wr, el)), hand = within(along, aim(at + HAND), 1.35), palm = unit(across(aim(at + PALM), hand), unit(across(front, hand), chestX));
      const tip = add(wr, hand, L.hand);
      return { sh, el, wr, hand, palm, ix: add(tip, palm, L.palm / 2), pinky: add(tip, palm, -L.palm / 2) };
    });

    const neck = within(spine, aim(NECK), 1.0), ears = add(chest, neck, L.neck), look = within(face, aim(LOOK), 1.45), earX = unit(across(aim(EARS), look), chestX), crown = unit(cross(look, earX));
    const joints = new Array<number>(99).fill(0), put = (i: number, p: V) => { joints[i * 3] = p[0]; joints[i * 3 + 1] = p[1]; joints[i * 3 + 2] = p[2]; };
    const head = (ahead: number, left: number, up: number) => add(add(add(ears, look, ahead * L.look), earX, left), crown, up);
    put(J.nose, head(1, 0, 0));
    for (const [i, k] of [[0, 1], [1, -1]] as const) {
      put(1 + i * 3, head(0.82, 0.015 * k, 0.035)); put(2 + i * 3, head(0.8, 0.03 * k, 0.035)); put(3 + i * 3, head(0.75, 0.045 * k, 0.035));
      put(7 + i, head(0, (L.ears / 2) * k, 0)); put(9 + i, head(0.85, 0.025 * k, -0.045));
      const a = arms[i], g = legs[i], q = SIDES[i];
      put(q.sh, a.sh); put(q.el, a.el); put(q.wr, a.wr); put(q.ix, a.ix); put(PINKY[i], a.pinky); put(21 + i, add(add(a.wr, a.hand, L.hand * 0.45), a.palm, L.palm * 0.8));
      put(q.hip, g.hip); put(q.kn, g.knee); put(q.an, g.ankle); put(q.he, g.heel); put(q.to, g.toe);
    }
    return { t, joints, footHeight: Math.max(0, Math.min(...legs.flatMap((g) => [g.heel[1], g.toe[1]]))) };
  }

  /** Works out how far a resting foot or hand is moved, or lets go of it softly. `from` leads from its print to the point that rests. */
  private hold(r: Rest, at: V, from: V, dt: number) {
    if (!r.on) { r.off = mix(r.off, [0, 0, 0], toward(dt, 60)); return; }
    // A real step that was too small to see as one: it glides over.
    const ex = at[0] - r.x - from[0], ez = at[2] - r.z - from[2], e = Math.hypot(ex, ez), over = e > 0.025 ? (1 - 0.025 / e) * toward(dt, 250) : 0;
    r.x += ex * over; r.z += ez * over;
    r.off = [r.x + from[0] - at[0], r.off[1] + (from[1] - at[1] - r.off[1]) * toward(dt, 40), r.z + from[2] - at[2]];
  }
}

/** Where a foot touches the floor: 0 is the heel, 1 is the toes. */
const tread = (heel: V, toe: V) => Math.min(1, Math.max(0, 0.5 + (heel[1] - toe[1]) / 0.06));
const aimsOf = (s: number[]) => Array.from({ length: AIMS }, (_, i) => unit([s[i * 3], s[i * 3 + 1], s[i * 3 + 2]]));

interface Body { src: V[]; aims: V[]; at: V; lengths: number[]; bones: number }

function read(f: PoseFrame): Body {
  const src = Array.from({ length: 33 }, (_, i) => f.joints.slice(i * 3, i * 3 + 3) as V), mid = (a: number, b: number) => mix(src[a], src[b], 0.5);
  const hips = mid(J.leftHip, J.rightHip), chest = mid(J.leftShoulder, J.rightShoulder), ears = mid(J.leftEar, J.rightEar);
  const lines: V[] = [sub(chest, hips), sub(src[J.leftHip], src[J.rightHip]), sub(src[J.leftShoulder], src[J.rightShoulder]), sub(ears, chest), sub(src[J.leftEar], src[J.rightEar]), sub(src[J.nose], ears)];
  const feet = SIDES.map((q, i) => {
    const pinky = size(src[PINKY[i]]) ? src[PINKY[i]] : src[q.ix];
    lines.push(sub(src[q.el], src[q.sh]), sub(src[q.wr], src[q.el]), sub(mix(src[q.ix], pinky, 0.5), src[q.wr]), sub(src[q.ix], pinky), sub(src[q.kn], src[q.hip]), sub(src[q.an], src[q.kn]), sub(src[q.to], src[q.he]));
    const foot = unit(sub(src[q.to], src[q.he])), an = sub(src[q.an], src[q.he]);
    return [dot(an, foot), size(across(an, foot))];
  });
  const long = lines.map(size), both = (i: number) => (long[LIMB + i] + long[LIMB + 7 + i]) / 2;
  const lengths = [long[SPINE], long[HIPS], long[CHEST], long[NECK], long[EARS], long[LOOK], ...[UPPER, FORE, HAND, PALM, THIGH, SHIN, FOOT].map(both), (feet[0][0] + feet[1][0]) / 2, (feet[0][1] + feet[1][1]) / 2];
  return { src, aims: lines.map((v) => unit(v)), at: hips, lengths, bones: long[SPINE] + both(THIGH) + both(SHIN) };
}

const join = (p: V[]) => p.flatMap((v) => v);
/** Left and right changed over: all of the body, or only the legs. */
function swap(f: PoseFrame, all: boolean): PoseFrame {
  const joints = [...f.joints];
  for (const [a, b] of [...(all ? [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22]] : []), [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]) {
    for (let c = 0; c < 3; c++) { joints[a * 3 + c] = f.joints[b * 3 + c]; joints[b * 3 + c] = f.joints[a * 3 + c]; }
  }
  return { ...f, joints };
}

/**
 * The lower half of a limb, folded only the way its joint can. `hinge` is the axis of a natural fold. `least` says how far
 * the real axis may turn away from it: 1 is not at all, -1 is any way.
 */
function bend(upper: V, lower: V, hinge: V, least: number): V {
  const fold = Math.min(2.7, angle(upper, lower)), h = unit(across(hinge, upper), unit(cross(upper, [0.3, 0.5, 0.8])));
  if (fold < 0.02) return lower;
  const n = unit(cross(upper, lower), h), c = dot(n, h), axis = c >= least ? n : within(h, n, Math.acos(least)), keep = c >= least ? 1 : step((c + 0.95) / (least + 0.95));
  const a = fold * keep;
  return unit(add([upper[0] * Math.cos(a), upper[1] * Math.cos(a), upper[2] * Math.cos(a)], cross(axis, upper), Math.sin(a)));
}

/** Middle and end of a limb that reaches for a point, folded to the side where its middle joint is now, at `most` this far from `or`. */
function reachFor(from: V, to: V, middle: V, a: number, b: number, or: V, most = Math.PI): [V, V] {
  const way = sub(to, from), d = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 0.02, size(way))), u = unit(way);
  const along = (a * a - b * b + d * d) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along)), aside = across(sub(middle, from), u);
  // A straight limb does not say which way it folds, so then the body decides.
  const usual = unit(across(or, u)), pole = within(usual, unit(add(aside, usual, Math.max(0, 0.06 - size(aside))), usual), most);
  return [add(add(from, u, along), pole, out), add(from, u, d)];
}
