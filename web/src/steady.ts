import { legSeen } from './jump';
import { J, type PoseFrame } from './types';

/** A tracked frame without the tracker's glitches. */
export interface SteadyFrame extends PoseFrame {
  /** Joints nobody measured in this frame. They are carried on from the frames before, and their visibility is 0. */
  guessed: number[];
  /** What the camera sees of the player. Without the legs in view, the legs in this frame are made up: calm, never the tracker's guess. */
  stance: Stance;
}
/** The whole body, or only the upper part of somebody who stands or sits. */
export type Stance = 'whole' | 'upper' | 'sitting';

/** Without a body for longer than this, nobody is there. */
const GAP_MS = 200;
/** A body in a wrong place for longer than this is the player after all. Somebody further away has to stay for longer. */
const AWAY_MS = 700, BEHIND_MS = 1500;
/** When the tracker names left and right the other way round for longer than this, it knows better. */
const SWAP_MS = 400;
/** Nobody changes sides without turning round, so while the toes point the same way the first naming counts for much longer. */
const SAME_WAY_MS = 3000;
/** How long the bones are measured before they keep their length. */
const LEARN_MS = 700, LEARN = 15;

/**
 * Legs that go have to stay away this long before it counts. Legs that come back count after three pictures: of somebody far away the
 * tracker is often unsure until just before the jump, and the figure has to jump with the player. The figure takes INTO_MS to change.
 */
const GONE_MS = 500, BACK_MS = 60, INTO_MS = 400;

const LEGS = [[J.leftKnee, J.rightKnee], [J.leftAnkle, J.rightAnkle], [J.leftHeel, J.rightHeel], [J.leftFoot, J.rightFoot]];
const ARMS = [[J.leftElbow, J.rightElbow], [J.leftWrist, J.rightWrist], [17, 18], [19, 20], [21, 22]];
const TRUNK = [[J.leftShoulder, J.rightShoulder], [J.leftHip, J.rightHip]], FACE = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10]];
/** Left and right of one bone are one length. A bone here is two joints of the left side; the last two go across. */
const SIDE: [number, number][] = [
  [J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.leftAnkle, J.leftHeel], [J.leftAnkle, J.leftFoot], [J.leftHeel, J.leftFoot],
  [J.leftShoulder, J.leftElbow], [J.leftElbow, J.leftWrist], [J.leftShoulder, J.leftHip],
];
const BONES: { a: number; b: number; kind: number }[] = [
  ...SIDE.flatMap(([a, b], kind) => [{ a, b, kind }, { a: a + 1, b: b + 1, kind }]),
  { a: J.leftShoulder, b: J.rightShoulder, kind: SIDE.length }, { a: J.leftHip, b: J.rightHip, kind: SIDE.length + 1 },
];
const KINDS = SIDE.length + 2;
/** Who gives way when a bone has the wrong length: knees and elbows most. Up and down a foot hardly does: that shows when it leaves the floor. */
const GIVE = new Array<number>(33).fill(1);
for (const i of [J.leftHip, J.rightHip, J.leftShoulder, J.rightShoulder]) GIVE[i] = 0.4;
for (const i of [J.leftAnkle, J.rightAnkle, J.leftWrist, J.rightWrist]) GIVE[i] = 0.6;
const FEET: [number, number][] = [[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]], SOLE = FEET.flat();
/** One camera sees depth worse, so depth takes more of the change. Much more would turn a little noise in depth into a leg that flips over. */
const DEPTH_GIVES = 1.5;
/** A joint that jumps is left out for this long at most. A real move that sudden shows one picture late. */
const DOUBT_MS = 40;

/** Slower than this, in m/s, is the tracker shaking and not the player moving: along the picture, and in depth. */
const SHAKES = 0.2, SHAKES_DEEP = 0.6, BEHIND = 0.025;
/** An arm and a leg: the joint it hangs from, the two that say whether the camera sees it, and all that move with it. */
const LIMBS = [
  { from: J.leftHip, judge: [J.leftKnee, J.leftAnkle], all: LEGS },
  { from: J.leftShoulder, judge: [J.leftElbow, J.leftWrist], all: ARMS },
];

const middle = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const ramp = (x: number, none: number, full: number) => Math.max(0, Math.min(1, (x - none) / (full - none)));
const share = (dt: number, hz: number) => 1 - Math.exp(-2 * Math.PI * hz * dt);

/** What is known after the last measured frame. Joints are kept from the middle of the hips. */
interface Known {
  t: number; root: number[]; rootV: number[]; at: number[]; v: number[];
  /** As the tracker said it, and how fast that goes. Shaking to and fro cancels out in it, moving does not. */
  said: number[]; saidV: number[]; rootSaid: number[]; pic: number[]; picV: number[]; foot: number;
}
interface Pin { since: number; x: number[]; z: number[]; held: boolean; off: number[] }

/**
 * Takes every answer of the tracker and gives back a steady one, without waiting for the next picture. It stays with one player,
 * puts swapped sides back, leaves out joints that jump, keeps the bones as long as they are, and keeps standing feet where they stand.
 */
export class Steady {
  private known: Known | null = null;
  /** Picture heights for one metre at the player. It is the distance to the camera, so crouching does not change it. */
  private size = 0;
  private awaySince = 0;
  /** How long the tracker takes for a picture. */
  private late = 0;
  /** How far a hidden limb follows the one the camera sees, 0 to 1: left and right leg, left and right arm. */
  private follows = [0, 0, 0, 0];
  private swapped = { all: 0, legs: 0, arms: 0 };
  /** Since when a joint is not believed. */
  private doubt: number[] = new Array(33).fill(0);
  /** How far the bones are used: 1 with the whole body in the picture, 0 without. What the tracker makes up outside the picture has no length to keep. */
  private whole = 0;
  private learned: number[][] = [];
  private bones: number[] | null = null;
  private learnFrom = 0;
  private pins: (Pin | null)[] = [null, null];

  /** The guard of a boxer instead of a calm stand while only the upper body is in view. */
  boxing = false;
  private stance: Stance | null = null;
  private other: { is: Stance; since: number } | null = null;
  /** How far the made-up legs are in use, and how far they sit, 0 to 1. Where they stand, and which way they face, as the direction from the right hip to the left. */
  private made = 0;
  private seat = 0;
  private spot: { x: number; z: number; turn: number; t: number } | null = null;

  reset() {
    this.known = this.bones = this.stance = this.other = this.spot = null;
    this.made = this.seat = 0;
    this.size = this.awaySince = this.learnFrom = this.whole = 0;
    this.swapped = { all: 0, legs: 0, arms: 0 };
    this.doubt.fill(0);
    this.follows.fill(0);
    this.learned = [];
    this.pins = [null, null];
  }

  /** One call per picture, also when the tracker saw nobody. `now` is the time of the call: a picture that shows nobody brings no time of its own. */
  push(f: PoseFrame | null, now: number): SteadyFrame | null {
    const g = this.next(f, now);
    return g && this.dress(g);
  }

  private next(f: PoseFrame | null, now: number): SteadyFrame | null {
    if (!f) return this.bridge(now - this.late);
    this.late = now - f.t;
    if (this.known && f.t < this.known.t - 1000) this.reset();
    const k = this.known;
    if (k && f.t <= k.t) return null;
    if (!f.picture) return { ...f, guessed: [], stance: 'whole' };
    if (k && !this.same(f, k)) {
      this.awaySince ||= f.t;
      const wait = (sizeOf(f) ?? this.size) < this.size * 0.75 ? BEHIND_MS : AWAY_MS;
      if (f.t - this.awaySince < wait) return this.bridge(f.t);
      this.reset();
    }
    this.awaySince = 0;
    const g = this.follow(f), is = stance(f, this.size);
    if (is === this.stance) this.other = null;
    else if (!this.other || (this.other.is === 'whole') !== (is === 'whole')) this.other = { is, since: f.t };
    else this.other.is = is;
    if (!this.stance || (this.other && f.t - this.other.since >= (is === 'whole' ? BACK_MS : GONE_MS))) { if (!this.stance) { this.made = is === 'whole' ? 0 : 1; this.seat = is === 'sitting' ? 1 : 0; } this.stance = is; this.other = null; }
    return { ...g, stance: this.stance };
  }

  /** With only the upper body in view: hips level and still, both feet on the floor, and everything above goes on as the player moves. */
  private dress(g: SteadyFrame): SteadyFrame {
    const j = g.joints, dt = this.spot ? Math.max(0, (g.t - this.spot.t) / 1000) : 0;
    // Real legs that come back in the middle of a push-off are taken over at once.
    const step = ((dt * 1000) / INTO_MS) * (g.stance === 'whole' ? 1 + 8 * Math.max(0, Math.abs(this.known?.rootV[1] ?? 0) - 0.7) : 1), to = (now: number, end: number) => now + Math.max(-step, Math.min(step, end - now));
    this.made = to(this.made, g.stance === 'whole' ? 0 : 1);
    if (g.stance !== 'whole') this.seat = to(this.seat, g.stance === 'sitting' ? 1 : 0);
    const mid = (a: number, c: number) => (j[a * 3 + c] + j[(a + 1) * 3 + c]) / 2, turn = Math.atan2(j[J.leftShoulder * 3 + 2] - j[J.rightShoulder * 3 + 2], j[J.leftShoulder * 3] - j[J.rightShoulder * 3]);
    // In the made-up stance the place and the direction hardly follow: a punch turns the shoulders, not the chair.
    if (!this.spot || this.made === 0) this.spot = { x: mid(J.leftHip, 0), z: mid(J.leftHip, 2), turn, t: g.t };
    else { const p = this.spot, go = share(dt, 0.15); p.x += (mid(J.leftHip, 0) - p.x) * go; p.z += (mid(J.leftHip, 2) - p.z) * go; p.turn += Math.atan2(Math.sin(turn - p.turn), Math.cos(turn - p.turn)) * go; p.t = g.t; }
    if (this.made === 0) return g;
    const soft = (x: number) => x * x * (3 - 2 * x), made = soft(this.made), seat = soft(this.seat), stand = this.boxing ? GUARD : CALM, { x, z, turn: a } = this.spot;
    const thigh = this.bones?.[0] ?? 0.42, shin = this.bones?.[1] ?? 0.41, size = (thigh + shin) / 0.83;
    /** From steps to the left and forward of the hips to the room. The tracker leans everybody towards the camera, and upright.ts takes that out again. */
    const place = ([left, up, ahead]: number[]) => [x + left * Math.cos(a) - ahead * Math.sin(a), up, z + left * Math.sin(a) + ahead * Math.cos(a) + up * LEAN];
    const spots = SIT.map((q, n) => q.map((v, c) => (v + (stand[n][c] - v) * (1 - seat)) * size)), hips = place([0, spots[0][1], 0]);
    const old = [0, 1, 2].map((c) => mid(J.leftHip, c)), out = j.map((v, i) => v - old[i % 3] + hips[i % 3]);
    spots.forEach((q, n) => { const p = place(q); for (let c = 0; c < 3; c++) out[MADE[n] * 3 + c] = p[c]; });
    const picture = g.picture && [...g.picture];
    if (picture) for (const i of MADE.slice(2)) picture[i * 3 + 2] = 0;
    return { ...g, joints: out.map((v, i) => j[i] + (v - j[i]) * made), footHeight: g.footHeight * (1 - made), picture, guessed: [...new Set([...g.guessed, ...MADE])] };
  }

  /** The same place and the same distance as a moment ago, as far as a body can move in that time. */
  private same(f: PoseFrame, k: Known): boolean {
    const dt = (f.t - k.t) / 1000, s = sizeOf(f), p = f.picture!;
    if (dt > 1) return !s || s > this.size * 0.7;
    const mid = (q: number[], v: number[] | null, c: number) => HIPS_SHOULDERS.reduce((a, i) => a + q[i * 3 + c] + (v ? v[i * 3 + c] * dt : 0), 0) / 4;
    const far = Math.hypot(mid(p, null, 0) - mid(k.pic, k.picV, 0), mid(p, null, 1) - mid(k.pic, k.picV, 1)) / this.size;
    return far < (s && (s < this.size * 0.7 || s > this.size * 1.45) ? 0.3 : 0.3 + 5 * dt);
  }

  private follow(f: PoseFrame): SteadyFrame {
    const joints = f.joints, picture = [...f.picture!], k = this.known, t = f.t, dt = k ? Math.max(0.004, (t - k.t) / 1000) : 0;
    const guessed: number[] = [], s = sizeOf(f), saidV = new Array<number>(99).fill(0);
    if (s) this.size = this.size ? this.size + (s - this.size) * share(dt || 0.03, 3) : s;

    const rootOf = () => [0, 1, 2].map((c) => (joints[J.leftHip * 3 + c] + joints[J.rightHip * 3 + c]) / 2);
    let root = rootOf(); const at = joints.map((v, i) => v - root[i % 3]), v = new Array<number>(99).fill(0), said = [...at], rootSaid = root, rootV = [0, 0, 0], picV = new Array<number>(99).fill(0);
    // After a long gap nothing from before says where a joint should be.
    if (k && dt < 0.35) {
      const next = k.at.map((p, i) => p + k.v[i] * dt);
      this.unswap(at, picture, next, t);
      root = root.map((m, c) => { const p = k.root[c], e = (m - k.rootSaid[c]) / dt; rootV[c] = k.rootV[c] + (e - k.rootV[c]) * share(dt, 5); return p + (m - p) * share(dt, 1 + 14 * Math.max(0, Math.abs(rootV[c]) - (c === 2 ? SHAKES_DEEP : SHAKES / 2), c === 2 ? 0 : (Math.abs(m - p) - BEHIND / 2) * 8)); });
      const flat = 0.22 + 200 * dt * dt, deep = 0.18 + 130 * dt * dt, off = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) / flat, (a[1] - b[1]) / flat, (a[2] - b[2]) / deep);
      for (let i = 0; i < 33; i++) {
        const o = i * 3, m = at.slice(o, o + 3), p = next.slice(o, o + 3);
        // No body part speeds up this fast.
        if (off(m, p) > 1 && !this.hidden(i) && (!this.doubt[i] || t - this.doubt[i] < DOUBT_MS - 8)) {
          this.doubt[i] ||= t;
          guessed.push(i);
          for (let c = 0; c < 3; c++) { at[o + c] = k.at[o + c] + k.v[o + c] * dt * 0.6; v[o + c] = k.v[o + c] * 0.6; }
          for (let c = 0; c < 2; c++) picture[o + c] = k.pic[o + c] + k.picV[o + c] * dt * 0.6;
          picture[o + 2] = 0;
          for (let c = 0; c < 3; c++) { said[o + c] = k.said[o + c]; saidV[o + c] = k.saidV[o + c] * 0.6; }
          continue;
        }
        this.doubt[i] = 0;
        for (let c = 0; c < 3; c++) { said[o + c] = m[c]; saidV[o + c] = k.saidV[o + c] + ((m[c] - k.said[o + c]) / dt - k.saidV[o + c]) * share(dt, 5); }
        // After a sudden stop the speed is gone but some of the way is left: further behind than the tracker shakes, it catches up.
        const fast = Math.max(Math.hypot(saidV[o], saidV[o + 1]) - SHAKES, (Math.hypot(m[0] - k.at[o], m[1] - k.at[o + 1]) - BEHIND) * 8);
        for (let c = 0; c < 3; c++) at[o + c] = k.at[o + c] + (m[c] - k.at[o + c]) * share(dt, c === 2 ? 0.6 + 2 * Math.max(0, Math.abs(saidV[o + 2]) - SHAKES_DEEP) : 0.8 + 14 * Math.max(0, fast));
      }
      this.mirror(at, f.picture!, dt, guessed);
      for (let i = 0; i < 33; i++) for (let c = 0; c < 2; c++) {
        const o = i * 3 + c, e = (picture[o] - k.pic[o]) / dt;
        picV[o] = k.picV[o] + (e - k.picV[o]) * share(dt, 5);
        picture[o] = k.pic[o] + (picture[o] - k.pic[o]) * share(dt, 1.2 + 14 * Math.max(0, Math.abs(picV[o]) / (this.size || 1) - SHAKES));
      }
    }

    const inside = legSeen(f) && HIPS_SHOULDERS.every((i) => f.picture![i * 3 + 1] > 0 && f.picture![i * 3 + 1] < 1);
    this.whole += ((inside ? 1 : 0) - this.whole) * share(dt || 0.03, 2);
    if (inside) this.learn(f);
    const whole = at.map((p, i) => p + root[i % 3]);
    const still = this.stand(whole, f, dt);
    const free = [...whole];
    if (this.bones) stretch(whole, this.bones, still);
    whole.forEach((p, i) => (whole[i] = free[i] + (p - free[i]) * this.whole));
    if (k && dt < 0.35) for (let i = 0; i < 99; i++) { const e = (at[i] - k.at[i]) / dt; v[i] = guessed.includes((i / 3) | 0) ? v[i] : k.v[i] + (e - k.v[i]) * share(dt, 10); }
    this.known = { t, root, rootV, at, v, said, saidV, rootSaid, pic: picture, picV, foot: f.footHeight };
    return { t, joints: whole, footHeight: f.footHeight, picture, guessed, stance: 'whole' };
  }

  private hidden(i: number) { return LIMBS.some((l, n) => l.all.some((pair) => pair.some((j, side) => j === i && this.follows[n * 2 + side] > 0.5))); }

  /**
   * Seen from the side one arm and one leg hide behind the others, and the tracker makes up where they are, new in every picture.
   * They do what the ones in view do, on their own side of the body. A limb the tracker sees somewhere else, as in a step, keeps its place.
   */
  private mirror(at: number[], seen: number[], dt: number, guessed: number[]) {
    LIMBS.forEach(({ from, judge, all }, n) => {
      const a = from * 3, b = a + 3, w = Math.hypot(at[b] - at[a], at[b + 2] - at[a + 2]) || 1, u = [(at[b] - at[a]) / w, (at[b + 2] - at[a + 2]) / w];
      const see = [0, 1].map((side) => (seen[(judge[0] + side) * 3 + 2] + seen[(judge[1] + side) * 3 + 2]) / 2);
      for (const side of [0, 1]) {
        const own = a + side * 3, other = a + (1 - side) * 3;
        const like = (i: number) => { const o = (all[i][1 - side]) * 3, d = [0, 1, 2].map((c) => at[o + c] - at[other + c]), out = 2 * (d[0] * u[0] + d[2] * u[1]); return [at[own] + d[0] - out * u[0], at[own + 1] + d[1], at[own + 2] + d[2] - out * u[1]]; };
        const far = Math.max(...[0, 1].map((i) => { const p = like(i), o = all[i][side] * 3; return Math.hypot(p[0] - at[o], p[1] - at[o + 1]); }));
        const id = n * 2 + side, want = ramp(see[side], 0.65, 0.5) * ramp(see[1 - side], 0.6, 0.8) * ramp(Math.abs(u[0]), 0.8, 0.6) * ramp(far, 0.5, 0.3);
        this.follows[id] += (want - this.follows[id]) * share(dt, 0.8);
        const go = this.follows[id];
        if (go < 0.01) continue;
        all.forEach((pair, i) => { const p = like(i), o = pair[side] * 3; for (let c = 0; c < 3; c++) at[o + c] += (p[c] - at[o + c]) * go; if (go > 0.5 && !guessed.includes(pair[side])) guessed.push(pair[side]); });
      }
    });
  }

  /** Puts left and right back when they changed places between two pictures: the whole body, only the legs or only the arms. */
  private unswap(at: number[], picture: number[], next: number[], t: number) {
    const far = (i: number, j: number) => Math.hypot(at[i * 3] - next[j * 3], at[i * 3 + 1] - next[j * 3 + 1], at[i * 3 + 2] - next[j * 3 + 2]);
    const turn = (what: keyof Steady['swapped'], judge: number[][], pairs: number[][]) => {
      let as = 0, other = 0;
      for (const [l, r] of judge) { as += far(l, l) + far(r, r); other += far(l, r) + far(r, l); }
      if (!(other < as * 0.5 && as - other > 0.08 * judge.length)) { this.swapped[what] = 0; return; }
      this.swapped[what] ||= t;
      if (t - this.swapped[what] > (toes(at) * toes(next) > 0.01 ? SAME_WAY_MS : SWAP_MS)) return;
      for (const [l, r] of pairs) for (const list of [at, picture]) for (let c = 0; c < 3; c++) [list[l * 3 + c], list[r * 3 + c]] = [list[r * 3 + c], list[l * 3 + c]];
    };
    turn('all', [...TRUNK, ...LEGS.slice(0, 2)], [...TRUNK, ...LEGS, ...ARMS, ...FACE]);
    turn('legs', LEGS, LEGS);
    turn('arms', ARMS.slice(0, 2), ARMS);
  }

  /** The length of every bone, from the first moments with a whole body in view. After that it hardly moves. */
  private learn(f: PoseFrame) {
    const now = measured(f);
    if (this.bones && this.learned.length === 0) { this.bones = this.bones.map((l, i) => l + (now[i] - l) * 0.002); return; }
    this.learnFrom ||= f.t;
    this.learned.push(now);
    if (this.learned.length < 5) return;
    this.bones = now.map((_, i) => middle(this.learned.map((l) => l[i])));
    if (this.learned.length >= LEARN && f.t - this.learnFrom >= LEARN_MS) this.learned = [];
  }

  /** A foot that stands stays at its place on the floor. Gives back the joints that must not be moved along it. */
  private stand(p: number[], f: PoseFrame, dt: number): Set<number> {
    const held = new Set<number>(), k = this.known;
    FEET.forEach((foot, side) => {
      let pin = this.pins[side];
      const low = Math.min(...foot.map((i) => p[i * 3 + 1])), x = foot.map((i) => p[i * 3]), z = foot.map((i) => p[i * 3 + 2]);
      const speed = k && dt ? Math.max(...foot.map((i, n) => Math.hypot(x[n] - k.at[i * 3] - k.root[0], (z[n] - k.at[i * 3 + 2] - k.root[2]) * 0.4))) / dt : 9;
      const away = pin ? Math.max(...foot.map((_, n) => Math.hypot(x[n] - pin!.x[n], (z[n] - pin!.z[n]) * 0.4))) : 0;
      if (f.footHeight > 0.02 || low > 0.06 || (pin?.held && away > 0.06) || (!pin?.held && speed > 0.5)) {
        // It leaves: what is left of the difference fades, or the foot would jump.
        this.pins[side] = null;
        return;
      }
      pin ??= this.pins[side] = { since: f.t, x, z, held: false, off: [] };
      if (!pin.held && f.t - pin.since < 100) { pin.x = x; pin.z = z; return; }
      pin.held = true;
      foot.forEach((i, n) => {
        pin!.x[n] += (x[n] - pin!.x[n]) * share(dt, 0.15); pin!.z[n] += (z[n] - pin!.z[n]) * share(dt, 0.15);
        p[i * 3] = pin!.x[n]; p[i * 3 + 2] = pin!.z[n];
        held.add(i);
      });
    });
    return held;
  }

  /** The body goes on as it moved, a little slower every moment. */
  private bridge(t: number): SteadyFrame | null {
    const k = this.known;
    if (!k || t - k.t > GAP_MS || t <= k.t) return null;
    const go = 0.12 * (1 - Math.exp(-(t - k.t) / 120)), picture = k.pic.map((p, i) => (i % 3 === 2 ? 0 : p + k.picV[i] * go));
    return { t, joints: k.at.map((p, i) => p + k.v[i] * go + k.root[i % 3] + k.rootV[i % 3] * go), footHeight: k.foot, picture, guessed: Array.from({ length: 33 }, (_, i) => i), stance: this.stance ?? 'whole' };
  }
}

/** Which way the toes point along the picture, in metres. */
const toes = (at: number[]) => FEET.reduce((a, [heel, toe]) => a + (at[toe * 3] - at[heel * 3]) / 2, 0);

/** The length of every kind of bone in one frame, left and right together. */
function measured({ joints: j }: PoseFrame): number[] {
  const now = new Array<number>(KINDS).fill(0), n = new Array<number>(KINDS).fill(0);
  for (const { a, b, kind } of BONES) { now[kind] += Math.hypot(j[a * 3] - j[b * 3], j[a * 3 + 1] - j[b * 3 + 1], j[a * 3 + 2] - j[b * 3 + 2]); n[kind]++; }
  return now.map((l, i) => l / n[i]);
}

/** Gives every bone its own length again. Joints in `held` stay on their place on the floor. */
function stretch(p: number[], bones: number[], held: Set<number>) {
  const give = (i: number, c: number) => (held.has(i) && c !== 1 ? 0.1 : SOLE.includes(i) && c === 1 ? 0.05 : GIVE[i] * (c === 2 ? DEPTH_GIVES : 1));
  for (let round = 0; round < 12; round++) for (const { a, b, kind } of BONES) {
    const L = bones[kind], d = [0, 1, 2].map((c) => p[b * 3 + c] - p[a * 3 + c]), l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    let w = 0;
    for (let c = 0; c < 3; c++) w += (give(a, c) + give(b, c)) * d[c] * d[c];
    if (w < 1e-6) continue;
    const m = Math.max(-0.5, Math.min(0.5, (l2 - L * L) / (2 * w)));
    for (let c = 0; c < 3; c++) { p[a * 3 + c] += m * give(a, c) * d[c]; p[b * 3 + c] -= m * give(b, c) * d[c]; }
  }
}

/** Hips, knees, ankles, heels and toes, left then right, and where they are in the made-up stances: metres to the left, up, and ahead. */
const MADE = [J.leftHip, J.rightHip, ...LEGS.flat()];
const both = (left: number[][]) => left.flatMap(([l, u, a]) => [[l, u, a], [-l, u, a]]);
const SIT = both([[0.1, 0.49, 0], [0.13, 0.49, 0.42], [0.13, 0.08, 0.42], [0.13, 0.03, 0.37], [0.16, 0.02, 0.57]]);
const CALM = both([[0.1, 0.9, 0], [0.12, 0.49, 0.05], [0.12, 0.08, 0], [0.12, 0.03, -0.05], [0.15, 0.02, 0.15]]);
/** The left foot in front, the right one behind and turned out, knees soft. */
const GUARD = [[0.1, 0.84, 0], [-0.1, 0.84, 0], [0.17, 0.48, 0.17], [-0.22, 0.45, 0], [0.17, 0.08, 0.16], [-0.25, 0.09, -0.19], [0.16, 0.03, 0.11], [-0.23, 0.06, -0.23], [0.19, 0.02, 0.31], [-0.32, 0.02, -0.07]];
/** The start value of upright.ts. */
const LEAN = 0.3;

/**
 * What one picture shows of the player. `size` is picture heights for one metre. At a desk the tracker gives legs too, under the
 * picture or folded into it, so legs only count when the hips are in view, and when they would not fit, only when they are seen well.
 * With room for the legs under the hips one knee is enough: that is a deep crouch with the feet hard to see, and nobody at a desk.
 */
export function stance(f: PoseFrame, size = sizeOf(f) ?? 0.5): Stance {
  const p = f.picture!, y = (i: number) => p[i * 3 + 1], see = (i: number) => p[i * 3 + 2], hip = (y(J.leftHip) + y(J.rightHip)) / 2;
  const legs = Math.max(...[0, 1].map((s) => (y(J.leftAnkle + s) < 1 && y(J.leftKnee + s) < 1 ? Math.min(see(J.leftKnee + s), see(J.leftAnkle + s)) : 0)));
  const knee = Math.max(...[0, 1].map((s) => (see(J.leftKnee + s) >= 0.6 && y(J.leftKnee + s) < 1 ? y(J.leftKnee + s) : 0)));
  if (hip < 1 && (hip + 0.8 * size < 1.05 ? knee || legSeen(f) : legs > 0.7 && legSeen(f))) return 'whole';
  if (hip < 1 && knee) return knee < hip + 0.2 * size ? 'sitting' : 'upper';
  // Taking a laptop on a table, so near that hips and legs are cut off: the head of somebody who stands is at the top of the picture or out of it.
  return y(J.nose) + 0.42 * size > 0.75 && hip > 0.85 ? 'sitting' : 'upper';
}

const HIPS_SHOULDERS = [J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip];
const RULERS = [[J.leftShoulder, J.leftHip], [J.rightShoulder, J.rightHip], [J.leftHip, J.leftKnee], [J.rightHip, J.rightKnee], [J.leftKnee, J.leftAnkle], [J.rightKnee, J.rightAnkle]];
/** Picture heights for one metre: the long bones in the picture against the same bones in metres, both as the camera sees them. */
function sizeOf({ joints: j, picture: p }: PoseFrame): number | null {
  const all = RULERS.flatMap(([a, b]) => { const m = Math.hypot(j[a * 3] - j[b * 3], j[a * 3 + 1] - j[b * 3 + 1]); return m > 0.1 ? [Math.hypot(p![a * 3] - p![b * 3], p![a * 3 + 1] - p![b * 3 + 1]) / m] : []; });
  return all.length < 3 ? null : middle(all);
}

/** How far to both sides in time the replay looks for one joint, in ms: along the picture, and in depth, which shakes more. */
const FLAT_MS = 26, DEEP_MS = 75;

/**
 * The frames of a jump that is over, for the replay. Now the pictures after a moment are known too, so a joint that is off for one
 * or two of them shows, and depth can be evened out without coming late. Only for looking at: jumps are measured before this.
 */
export function settle(frames: PoseFrame[]): PoseFrame[] {
  if (frames.length < 5) return frames;
  const ts = frames.map((f) => f.t), root = frames.map((f) => [0, 1, 2].map((c) => (f.joints[J.leftHip * 3 + c] + f.joints[J.rightHip * 3 + c]) / 2));
  const out = frames.map((f) => ({ ...f, joints: new Array<number>(99) }));
  /** A straight line through the neighbours, the nearest counting most. A steady movement stays where it is. */
  const even = (v: number[], i: number, sigma: number) => {
    let w = 0, wx = 0, wxx = 0, y = 0, xy = 0;
    for (let n = i; n >= 0 && ts[i] - ts[n] < sigma * 3; n--) add(n);
    for (let n = i + 1; n < v.length && ts[n] - ts[i] < sigma * 3; n++) add(n);
    function add(n: number) { const x = ts[n] - ts[i], k = Math.exp(-0.5 * (x / sigma) ** 2); w += k; wx += k * x; wxx += k * x * x; y += k * v[n]; xy += k * x * v[n]; }
    const d = w * wxx - wx * wx;
    return d > w * w * sigma * sigma * 0.05 ? (wxx * y - wx * xy) / d : y / w;
  };
  const hips = root.map((_, i) => [0, 1, 2].map((c) => even(root.map((p) => p[c]), i, c === 2 ? DEEP_MS : FLAT_MS)));
  for (let o = 0; o < 99; o++) {
    const c = o % 3, v = frames.map((f, i) => f.joints[o] - root[i][c]);
    // Off from the middle of its five nearest by more than a body does in that time: the middle is believed.
    const clean = v.map((x, i) => { const near = v.slice(Math.max(0, i - 2), i + 3), m = middle(near); return near.length > 3 && Math.abs(x - m) > (c === 2 ? 0.08 : 0.14) ? m : x; });
    clean.forEach((_, i) => { out[i].joints[o] = hips[i][c] + even(clean, i, c === 2 ? DEEP_MS : FLAT_MS); });
  }
  const bones = lengths(frames), none = new Set<number>();
  for (const f of out) stretch(f.joints, bones, none);
  return out;
}

/** The usual length of every bone in these frames. */
function lengths(frames: PoseFrame[]): number[] {
  const all = frames.filter(legSeen).map(measured);
  return Array.from({ length: KINDS }, (_, i) => middle((all.length ? all : frames.map(measured)).map((l) => l[i])));
}
