import { fitAt } from '../analysis';
import type { Rep } from '../contract';
import { J, type PoseFrame } from '../types';

/**
 * Push-ups right in front of a laptop that stands on the floor. The picture has the head, the shoulders, the arms and sometimes the
 * hands. The hips and feet are hidden behind the body, so everything here comes from the picture and nothing from the tracker's
 * metres, which hang on hips nobody sees.
 *
 * All lengths are in shoulder widths of the player at the top, so the distance to the camera and the size of the player drop out.
 */

export interface FrontNumbers {
  /** 0 is the player's own top, 1 is upper arms level with the floor. Null when the shoulders left the picture at the bottom. */
  depth: number | null;
  /** The same for each arm. Null for an arm that was not seen. */
  left: number | null;
  right: number | null;
  /** How far the elbows point out to the side at the bottom, in degrees: 0 along the body, 90 straight out. */
  flare: number | null;
  /** From the front the hips are hidden behind the chest, so this is never known here. */
  sag: null;
}
export interface FrontRep extends Rep { flaw: string | null; front: FrontNumbers }

/** Upper arms level with the floor and forearms upright: the shoulders have come down by this share of their height above the hands. */
const FULL = 0.52;
/** Shoulders above the hands and above the elbows with straight arms, in shoulder widths, for hands or elbows nobody saw. */
const ARM = 1.5, UPPER = 0.8;
/** From this share of the full depth a repetition is real: a quarter, which reads a little less from close by. From the other one it is deep enough. */
export const COUNTS = 0.19, DEEP = 0.7;
/** It also has to be this far under the known top, and this long under half of its own depth in ms, or only the picture trembled. */
const UNDER = 0.15, WIDE = 200;
/** Down begins here, and a repetition is over with this much of the way back done. */
const BEGINS = 0.1, OVER = 0.85;
/**
 * How fast the known top follows, as a time constant in ms: up at once, down only slowly, or it would go down along with the player.
 * And how much the highest point before a repetition may sink in a second. Nobody does a push-up that slowly.
 */
const FOLLOWS_UP = 200, FOLLOWS_DOWN = 3000, SINKS = 0.05;
/** Smoothing, and how far behind the newest picture the depth is read. */
const SIGMA = 45, LAG = 45;
/** Longer at the bottom is lying down for a rest, longer without shoulders is gone. */
const LONGEST = 8000;
const GONE = 2500;
/** How long somebody has to be in position before the top is known, and out of it before it is forgotten. */
const LEARN = 500, FORGET = 700;
/** Arms still bent this much at the top were not straight. */
const BENT = 0.25;
/** One arm this much deeper than the other did more of the work. */
const UNEVEN = 0.3;
/** In a push-up the arms bend about as much as the shoulders come down. For somebody who leans in to the screen it is half of that at most. */
const BENDS = 0.65;

const x = (f: PoseFrame, i: number) => f.picture![i * 3], y = (f: PoseFrame, i: number) => f.picture![i * 3 + 1], sure = (f: PoseFrame, i: number) => f.picture![i * 3 + 2];
/** Seen and not guessed. The tracker also places what lies outside of the picture, with a low score. */
export const seen = (f: PoseFrame, i: number) => sure(f, i) >= 0.5 && y(f, i) > -0.05 && y(f, i) < 1.05;
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };

/** The value with half of the weight on each side. One wrong reading cannot move it far. */
function balance(all: { v: number; w: number }[]): number {
  const s = [...all].sort((a, b) => a.v - b.v), half = s.reduce((a, { w }) => a + w, 0) / 2;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    if (sum + s[i].w > half) return i && sum + s[i].w / 2 < half + 1e-9 && half - sum < s[i].w / 2 ? s[i].v + (s[i - 1].v - s[i].v) * (0.5 - (half - sum) / s[i].w) : s[i].v;
    sum += s[i].w;
  }
  return s[s.length - 1].v;
}

/** One picture, in picture heights. An arm is null when its elbow was not seen, a hand when its wrist was not. */
export interface Look {
  t: number;
  width: number;
  shoulder: number;
  x: number;
  shoulders: [number, number];
  elbows: ({ up: number; out: number } | null)[];
  hands: (number | null)[];
  head: number | null;
  /** Hips under the shoulders, in shoulder widths: 1.4 for somebody who stands or sits, less than 1 on hands and toes. */
  hips: number;
}

export function look(f: PoseFrame): Look | null {
  if (!f.picture) return null;
  const L = J.leftShoulder, R = J.rightShoulder, width = Math.hypot(x(f, L) - x(f, R), y(f, L) - y(f, R));
  // Under the picture the tracker still says about where the shoulders are, as long as it sees the head.
  if (Math.min(sure(f, L), sure(f, R)) < 0.3 || width < 0.06) return null;
  const mid = (y(f, L) + y(f, R)) / 2, way = Math.sign(x(f, L) - x(f, R)) || 1;
  const face = [J.nose, J.leftEar, J.rightEar].filter((i) => seen(f, i));
  return {
    t: f.t, width, shoulder: mid, x: (x(f, L) + x(f, R)) / 2, shoulders: [y(f, L), y(f, R)],
    elbows: [0, 1].map((s) => (seen(f, J.leftElbow + s) ? { up: y(f, J.leftElbow + s) - y(f, L + s), out: (x(f, J.leftElbow + s) - x(f, L + s)) * (s ? -way : way) } : null)),
    hands: [0, 1].map((s) => (seen(f, J.leftWrist + s) ? y(f, J.leftWrist + s) - y(f, L + s) : null)),
    head: face.length ? middle(face.map((i) => y(f, i))) : null,
    hips: ((y(f, J.leftHip) + y(f, J.rightHip)) / 2 - mid) / width,
  };
}

/** On straight arms, chest to the floor, facing the camera: where a push-up begins and ends. Nobody sees the hips from here, so without `hips` only the arms are asked. */
export function onArms(l: Look, hips = true): boolean {
  if ((hips && l.hips > 1.25) || Math.abs(l.shoulders[0] - l.shoulders[1]) > 0.4 * l.width) return false;
  const arms = l.elbows.map((e, s) => {
    const hand = l.hands[s];
    // Typing or leaning on the elbows, the hands are hardly under the elbows. In a push-up they are a whole arm under the shoulders.
    if (hand !== null) return hand > 1.05 * l.width && (!e || e.up > 0.4 * l.width);
    return e ? (!hips || l.hips < 1.05) && e.up > 0.55 * l.width : null;
  });
  return arms.some((a) => a) && !arms.some((a) => a === false);
}

/** The top of this player: how things look with straight arms. */
interface Top { width: number; shoulder: number; x: number; head: number | null; elbows: (number | null)[]; hands: (number | null)[]; tilt: number }

function topOf(all: Look[]): Top {
  const of = (v: (number | null)[]) => { const s = v.filter((n) => n !== null); return s.length * 3 >= all.length ? middle(s) : null; };
  return {
    width: middle(all.map((l) => l.width)), shoulder: middle(all.map((l) => l.shoulder)), x: middle(all.map((l) => l.x)), head: of(all.map((l) => l.head)),
    elbows: [0, 1].map((s) => of(all.map((l) => l.elbows[s]?.up ?? null))), hands: [0, 1].map((s) => of(all.map((l) => l.hands[s]))),
    tilt: middle(all.map((l) => l.shoulders[0] - l.shoulders[1])),
  };
}

interface Point { t: number; body: number; raw: number; d: number; arms: (number | null)[]; out: number | null; lifted: boolean; width: number; low: number }

/** How deep this picture is, from everything that is in it. */
function measure(l: Look, top: Top): Point {
  const w = top.width, reach = middle([top.hands[0], top.hands[1], ARM * w].filter((h) => h !== null && h > w).slice(0, 2) as number[]) || ARM * w;
  // Coming down also brings the shoulders nearer, and that alone moves them up in the picture. So heights count from the level of the
  // camera, which in a laptop on the floor is about one shoulder width under the shoulders at the top.
  const level = top.shoulder + w, down = (now: number, was: number) => ((level - was) / w - (level - now) / l.width) / ((FULL * reach) / w);
  const body = down(l.shoulder, top.shoulder), votes = [{ v: body, w: 1 }], arms: (number | null)[] = [null, null];
  for (const s of [0, 1]) {
    const own: number[] = [], e = l.elbows[s], h = l.hands[s];
    // Nearer to the camera everything is larger, so this picture's own width is the ruler for the arms.
    if (h !== null) own.push(((top.hands[s] ?? ARM * w) / w - h / l.width) / ((FULL * (top.hands[s] ?? ARM * w)) / w));
    if (e) own.push(1 - e.up / l.width / ((top.elbows[s] ?? UPPER * w) / w));
    for (const v of own) votes.push({ v, w: 1 });
    if (own.length) arms[s] = own.reduce((a, b) => a + b, 0) / own.length;
  }
  // The head also nods, so it only helps out.
  if (l.head !== null && top.head !== null) votes.push({ v: down(l.head, top.head), w: 0.6 });
  const outs = l.elbows.flatMap((e) => (e ? [e.out / l.width] : []));
  return {
    t: l.t, body, raw: balance(votes), d: 0, arms, out: outs.length === 2 ? (outs[0] + outs[1]) / 2 : null, width: l.width,
    lifted: l.elbows.some((e, s) => l.hands[s] !== null && (l.hands[s]! < -0.1 * l.width || (e !== null && l.hands[s]! < e.up - 0.35 * l.width))),
    low: Math.max(l.shoulder, l.head ?? 0),
  };
}

/** Counts push-ups seen from the front. Every picture with a body goes in, a finished repetition comes out, good or bad. */
export class FrontPushup {
  private looks: Look[] = [];
  private top: Top | null = null;
  private points: Point[] = [];
  /** Repetitions that are finished and not handed out yet. */
  private found: FrontRep[] = [];
  /** The hips agree that he is on his hands. The tracker may also guess them under the chest, as if he stood, and then the arms have to show it. */
  private flat = false;
  /** The first repetition that only the arms showed. Getting down looks the same, so it waits for a second one from the same place. */
  private first: { rep: FrontRep; width: number; shoulder: number } | null = null;
  private shown = false;
  private n = 0;
  private last = -Infinity;
  private placedAt = -Infinity;
  private fineAt = -Infinity;
  /** The highest point since the last repetition, and the lowest one since then. */
  private high: { t: number; d: number } | null = null;
  private low: { t: number; d: number } | null = null;
  private fastest = 0;
  private cut = false;
  /** Since when the way up stands still. */
  private slowAt = 0;

  /** 0 at the player's own top, 1 with the upper arms level. Null until the top is known. */
  get depth(): number | null { return this.top && this.points.length ? Math.max(0, Math.min(1, this.points[this.points.length - 1].d)) : null; }
  /** In position, with the top known. */
  get ready() { return this.top !== null && (this.flat || this.shown); }
  /** In the middle of a repetition: then a body that is gone for a moment is under the picture and not gone. */
  get under() { return this.low !== null; }

  reset() { this.looks = []; this.found = []; this.forget(); this.low = null; this.placedAt = this.fineAt = this.last = -Infinity; this.cut = false; }

  private forget() { this.points = []; this.top = this.high = this.first = null; this.flat = this.shown = false; }

  push(f: PoseFrame): FrontRep | null {
    if (!Number.isFinite(f.t) || f.t <= this.last) return null;
    const l = look(f);
    if (!l) return null;
    const gap = f.t - this.last, before = this.points[this.points.length - 1];
    if (gap > GONE) this.reset();
    // It went down out of the picture. How deep it went, nobody saw.
    else if (gap > 180 && before && before.d > BEGINS && before.low > 0.8) this.cut = true;
    this.last = f.t;
    this.looks.push(l);
    while (this.looks[0].t < f.t - (this.top ? 1500 : 4000)) this.looks.shift();
    // As soon as the hips agree, the top is learned again from there.
    if (!this.flat && onArms(l)) { this.forget(); this.low = null; this.flat = true; }
    const on = (q: Look) => onArms(q, this.flat), placed = on(l), knew = this.top !== null;
    if (placed) this.placedAt = f.t;
    this.learn(l, on);
    if (!this.top) return this.found.shift() ?? null;
    // Somebody who starts at once: what came since he was first on straight arms is measured now, so his first repetition is not lost.
    if (!knew) for (const q of this.looks.slice(this.looks.findIndex(on), -1)) { this.points.push(measure(q, this.top)); this.keep(this.turn()); }
    this.points.push(measure(l, this.top));
    while (this.points.length > 2 && this.points[0].t < f.t - LONGEST - 4000) this.points.shift();
    this.keep(this.turn());
    return this.found.shift() ?? null;
  }

  private keep(rep: FrontRep | null) { if (rep) this.found.push(rep); }

  /** Where the top is: from the first half second in position, and then again from every rest at the top. */
  private learn(l: Look, on: (q: Look) => boolean) {
    const { top } = this;
    const d = this.points[this.points.length - 1]?.d ?? 0;
    // Standing or sitting up. Arms that are only bent for a while do not end the set.
    if ((l.hips < 1.35 || !this.flat) && d > -0.6) this.fineAt = l.t;
    if (top && !this.low && (l.t - this.fineAt > FORGET || l.t - this.placedAt > LONGEST)) { this.forget(); return; }
    if (!on(l)) return;
    if (!top) {
      const good = this.looks.filter(on);
      if (good.length < 5 || l.t - good[0].t < LEARN) return;
      // Somebody who starts at once is at the top only for a part of this time.
      const best = [...good].sort((a, b) => a.shoulder - b.shoulder).slice(0, Math.max(5, Math.ceil(good.length * 0.5)));
      this.top = topOf(best);
      return;
    }
    if (this.low) return;
    const recent = this.looks.filter((q) => q.t > l.t - 400), spread = (Math.max(...recent.map((q) => q.shoulder)) - Math.min(...recent.map((q) => q.shoulder))) / top.width;
    if (recent.length < 5 || spread > 0.12 || !recent.every(on)) return;
    const share = 1 - Math.exp(-(l.t - this.looks[this.looks.length - 2].t) / (d < 0 ? FOLLOWS_UP : FOLLOWS_DOWN));
    const now = topOf(recent), mix = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + (b - a) * share);
    // Arms that stay bent between two repetitions are not a new top.
    if ((now.shoulder - top.shoulder) / top.width > 0.2 && now.elbows.some((e, s) => e !== null && top.elbows[s] !== null && e / now.width < 0.85 * (top.elbows[s]! / top.width))) return;
    this.top = {
      width: mix(top.width, now.width)!, shoulder: mix(top.shoulder, now.shoulder)!, x: mix(top.x, now.x)!, head: mix(top.head, now.head), tilt: mix(top.tilt, now.tilt)!,
      elbows: top.elbows.map((e, s) => mix(e, now.elbows[s])), hands: top.hands.map((h, s) => mix(h, now.hands[s])),
    };
  }

  /** Follows the depth from one turning point to the next. Only the player's own ups and downs count, never a fixed angle. */
  private turn(): FrontRep | null {
    const all = this.points, newest = all[all.length - 1], near = all.slice(-40), at = Math.max(newest.t - LAG, near[0].t);
    const { value: d, slope } = fitAt(near.map((p) => p.t), near.map((p) => p.raw), at, SIGMA);
    newest.d = d;
    if (!this.high) { this.high = { t: at, d }; return null; }
    if (!this.low) {
      if (d <= this.high.d + 0.02 || at - this.high.t > 4000) this.high = { t: at, d: Math.min(d, this.high.d + (SINKS * Math.max(0, at - this.high.t)) / 1000) };
      else if (d > this.high.d + BEGINS) { this.low = { t: at, d }; this.fastest = 0; this.cut = false; }
      return null;
    }
    if (d >= this.low.d) { this.low = { t: at, d }; this.fastest = 0; }
    if (at - this.high.t > LONGEST) { this.high = { t: at, d }; this.low = null; return null; }
    const size = this.low.d - this.high.d, back = this.low.d - d;
    this.fastest = Math.max(this.fastest, -slope);
    // Up again, or stopped on the way up, or going down again from there. Less than half of the way back is a wobble.
    const up = d < BEGINS || (back >= OVER * size && d < BENT), half = back >= Math.max(0.5 * size, 0.1);
    if (!half || -slope > 0.12 * this.fastest) this.slowAt = 0; else this.slowAt ||= at;
    if (!up && !(this.slowAt && at - this.slowAt > 120)) return null;
    const rep = this.finish(at, d, up), done = rep && !this.flat ? this.second(rep) : rep;
    this.high = { t: at, d };
    this.low = null;
    this.slowAt = 0;
    return done;
  }

  /** Without the hips: two repetitions from the same place are push-ups, and from then on each one counts at once. */
  private second(rep: FrontRep): FrontRep | null {
    if (this.shown) return rep;
    const { first } = this, from = this.looks.reduce((a, b) => (Math.abs(b.t - rep.start) < Math.abs(a.t - rep.start) ? b : a)), here = { rep, width: from.width, shoulder: from.shoulder };
    if (!first || Math.abs(here.width / first.width - 1) > 0.15 || Math.abs(here.shoulder - first.shoulder) > 0.15 * first.width) { this.first = here; return null; }
    this.shown = true;
    this.found.push(first.rep);
    return rep;
  }

  private finish(end: number, d: number, up: boolean): FrontRep | null {
    const from = this.high!, low = this.low!, size = low.d - from.d, ts = this.points.map((p) => p.t), ds = this.points.map((p) => p.raw);
    const cut = this.cut;
    this.cut = false;
    if (cut ? low.d <= BEGINS : size < COUNTS || low.d < UNDER) return null;
    const during = this.points.filter((p) => p.t >= from.t && p.t <= end), bottom = during.filter((p) => p.d > low.d - 0.15 * size);
    // A hand that comes off the floor, somebody who only comes nearer, or a turn: no push-up.
    if (during.filter((p) => p.lifted).length > during.length * 0.3 || (middle(bottom.map((p) => p.width)) > 2.4 * this.top!.width && !bottom.some((p) => p.arms.some((a) => a !== null)))) return null;
    if (!this.flat) {
      const bends = during.flatMap((p) => { const a = p.arms.filter((v) => v !== null); return p.body > 0.15 && a.length ? [a.reduce((m, v) => m + v, 0) / a.length / p.body] : []; });
      if (bends.length < 3 || middle(bends) < BENDS) return null;
    }
    const value = (t: number) => fitAt(ts, ds, t, SIGMA).value;
    /** When the depth passes a share of the way, looking from the bottom outwards. */
    const cross = (level: number, dir: 1 | -1, base: number) => { let t = low.t; while (t > from.t - 200 && t < end + 60 && value(t) > base + level * (low.d - base)) t += dir * 10; return t; };
    if (!cut && cross(0.5, 1, from.d) - cross(0.5, -1, from.d) < WIDE) return null;
    // From 15 to 85 percent takes half of the time of a soft start and stop.
    const downMs = Math.max(120, (cross(0.85, -1, from.d) - cross(0.15, -1, from.d)) / 0.5), upMs = Math.max(120, (cross(0.15, 1, up ? Math.min(from.d, d) : d) - cross(0.85, 1, up ? Math.min(from.d, d) : d)) / 0.5);
    const arm = (s: number) => { const v = bottom.map((p) => p.arms[s]).filter((a) => a !== null); return v.length * 2 > bottom.length ? middle(v) : null; };
    const left = arm(0), right = arm(1), outs = bottom.map((p) => p.out).filter((o) => o !== null);
    const depth = cut ? null : Math.min(1, Math.max(0, low.d)), front: FrontNumbers = {
      depth, left, right, sag: null,
      // With the upper arm level, what is not to the side is to the back. Higher up part of it still points down, so there it stays open.
      flare: depth !== null && depth >= DEEP && outs.length * 2 > bottom.length ? (Math.asin(Math.min(1, Math.max(0, middle(outs) / UPPER))) * 180) / Math.PI : null,
    };
    return {
      n: ++this.n, start: Math.min(from.t, cross(0.15, -1, from.d)), bottom: low.t, end, seenBy: 'camera', downMs, upMs, lowAngle: null, lineOff: null, shake: null, headTilt: null,
      flaw: flawOf(front, d < BENT), front,
    };
  }
}

/** The one thing that kept a repetition from being clean, or null. */
function flawOf({ depth, left, right }: FrontNumbers, up: boolean): string | null {
  if (left !== null && right !== null && Math.abs(left - right) > UNEVEN) return `${left > right ? 'Left' : 'Right'} arm did the work`;
  if (depth !== null && depth < DEEP) return depth < 0.45 ? 'Only a little way down' : 'Half way down';
  return up ? null : 'Arms not straight at the top';
}
