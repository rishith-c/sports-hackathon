import type { Rep } from '../contract';
import type { PoseFrame, Side } from '../types';
import { forwardLean, inPosition, jointAngle, lineOff, nearness } from './body';
import type { Move } from './move';

/** Milliseconds. Numbers are ready this long after they happen, because smoothing needs a look at both sides. */
const DELAY = 110;
const BLUR = 45;
/** After a gap this long the body may be doing something else, so a half-seen repetition is dropped. */
const LOST = 600;
const MEMORY = 20_000;
/** Share of the ideal way from rest to the far end: where a repetition may begin, and how much of it has to be done to count. */
const START = 0.25, COUNTS = 0.4;
/** The same where every real repetition counts, also a sloppy one: from under a quarter of the way, and from arms that never got straight. */
const ANY_START = 0.15, ANY_COUNTS = 0.22, ANY_BASE = 0.8;
/** Not this far down, or still this much bent at the top, and a repetition was not clean. */
const SHALLOW = 0.6, BENT = 0.4;
/** Nobody lowers or lifts in less time than this. Shorter is the tracker jumping. */
const QUICKEST = 90;
/** One Rep for each piece of a hold. */
export const HOLD_PIECE = 5000;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

interface Raw {
  t: number;
  angle: number;
  line: number | null;
  /** In the position the move asks for. */
  placed: boolean;
}
interface Point extends Raw { u: number }

/** One movement of one joint, there and back. */
interface Stroke {
  start: number;
  peak: number;
  end: number;
  angle: number;
  /** How much of the full movement was done. 1 reached `turn`. */
  size: number;
  awayMs: number;
  backMs: number;
  line: number | null;
  /** Where it ended: 0 is the move's rest angle. */
  rest: number;
}

/**
 * Follows one joint and finds each time it goes from rest to the far end and back.
 * `u` is how far along it is: 0 at the move's rest angle, 1 at its turn angle, whichever way the joint bends.
 */
class Follower {
  private raw: Raw[] = [];
  readonly points: Point[] = [];
  private waiting = 0;
  private out = false;
  private restFrom = -Infinity;
  private outAt = 0;
  private base = 0;
  private peak = { t: 0, u: 0 };
  private low = { t: 0, u: 0 };
  private readonly range: number;

  constructor(private readonly move: Move, private readonly all = false) { this.range = move.turn - move.rest || 1; }

  reset() { this.raw = []; this.points.length = 0; this.waiting = 0; this.out = false; this.restFrom = -Infinity; }

  /** Smooths what came in. Returns the new points and, when one just ended, the stroke. */
  push(r: Raw): { points: Point[]; stroke: Stroke | null } {
    const raw = this.raw;
    raw.push(r);
    // One wild frame between two calm ones is a tracking mistake.
    const n = raw.length;
    if (n > 2) {
      const [a, b, c] = raw.slice(-3), up = b.angle - a.angle, down = b.angle - c.angle;
      if (up * down > 0 && Math.min(Math.abs(up), Math.abs(down)) > 35) b.angle = (a.angle + c.angle) / 2;
    }
    const points: Point[] = [];
    let stroke: Stroke | null = null;
    while (this.waiting < n && raw[this.waiting].t <= r.t - DELAY) {
      const p = this.smooth(this.waiting++);
      this.points.push(p);
      points.push(p);
      stroke = this.step(p) ?? stroke;
    }
    while (raw.length && raw[0].t < r.t - MEMORY) { raw.shift(); this.waiting--; }
    while (this.points.length && this.points[0].t < r.t - MEMORY) this.points.shift();
    return { points, stroke };
  }

  private smooth(i: number): Point {
    const { raw } = this, at = raw[i];
    let w = 0, a = 0, lw = 0, l = 0;
    const add = (r: Raw) => {
      const k = Math.exp(-0.5 * ((r.t - at.t) / BLUR) ** 2);
      w += k; a += k * r.angle;
      if (r.line !== null) { lw += k; l += k * r.line; }
    };
    for (let j = i; j >= 0 && raw[j].t >= at.t - DELAY; j--) add(raw[j]);
    for (let j = i + 1; j < raw.length && raw[j].t <= at.t + DELAY; j++) add(raw[j]);
    const angle = a / w;
    return { t: at.t, angle, line: lw > 0 ? l / lw : null, placed: at.placed, u: (angle - this.move.rest) / this.range };
  }

  private step(p: Point): Stroke | null {
    if (!this.out) {
      // Everyone rests a little differently, so measure from where this person really was in the last seconds.
      let base = p.u;
      for (let i = this.points.length - 1; i >= 0 && this.points[i].t >= Math.max(this.restFrom, p.t - 3000); i--) base = Math.min(base, this.points[i].u);
      const allowed = this.all ? ANY_BASE : Math.max(0.45, 30 / Math.abs(this.range));
      if (p.u - base > (this.all ? ANY_START : START) && Math.abs(base) <= allowed) {
        this.out = true; this.outAt = p.t; this.base = base; this.peak = { t: p.t, u: p.u }; this.low = { t: p.t, u: p.u };
      }
      return null;
    }
    if (p.u > this.peak.u) { this.peak = { t: p.t, u: p.u }; this.low = { t: p.t, u: p.u }; }
    if (p.u < this.low.u) this.low = { t: p.t, u: p.u };
    const size = this.peak.u - this.base, back = this.peak.u - this.low.u;
    if (p.t - this.outAt > 15_000) { this.out = false; this.restFrom = p.t; return null; }
    const before = this.before(p.t - 130), halfBack = back >= size / 2;
    const settled = (this.all ? halfBack && p.u - this.base < Math.min(0.2, 0.4 * size) : p.u - this.base < 0.2) && before !== null && before.u - p.u < 0.03;
    const again = halfBack && p.u - this.low.u > Math.max(0.15, 6 / Math.abs(this.range));
    const stopped = halfBack && p.t - this.low.t > 1000;
    if (!settled && !again && !stopped) return null;
    this.out = false;
    this.restFrom = this.low.t;
    // Real tracking reads less bend than there is, so a repetition needs under half of the ideal way, but always a clear number of degrees.
    // Arms that hang straight and settle on the floor change by a few degrees too. A bend is only real where it can be seen as one.
    if (this.all) return size >= ANY_COUNTS && this.peak.u >= ANY_COUNTS && size * Math.abs(this.range) >= 15 ? this.measure(size) : null;
    if (size >= COUNTS && size * Math.abs(this.range) >= 15) return this.measure(size);
    // A partial push-up still deserves feedback. Require a down-and-back
    // elbow bend with support from several frames, not one noisy peak.
    const m = this.move;
    if (m.kind !== 'reps' || m.position !== 'faceDown' || m.joint !== 'elbow'
        || m.first !== 'down' || m.sides !== 'both' || !m.straight) return null;
    if (Math.min(size, back) * Math.abs(this.range) < 21) return null;
    const stroke = this.measure(size);
    if (!stroke) return null;
    const part = this.raw.filter(x => x.t >= stroke.start - 100 && x.t <= stroke.end + 100);
    if (part.some((x,i) => !x.placed || (i && x.t - part[i - 1].t > 150))) return null;
    const angleAt = (t: number) => part.filter(x => Math.abs(x.t - t) <= 100).map(x => x.angle);
    const low = angleAt(this.peak.t), start = angleAt(stroke.start), end = angleAt(stroke.end);
    if (Math.min(start.length, low.length, end.length) < 2) return null;
    return Math.min(mean(start), mean(end)) - mean(low) >= 20 ? stroke : null;
  }

  private before(t: number): Point | null {
    for (let i = this.points.length - 1; i >= 0; i--) if (this.points[i].t <= t) return this.points[i];
    return null;
  }

  /** Times and angles of the stroke that just ended. */
  private measure(size: number): Stroke | null {
    const pts = this.points, last = this.low, top = pts.findIndex((p) => p.t === this.peak.t);
    /** The moment the joint crosses a share of the way, looking from the peak outwards. */
    const cross = (from: number, dir: 1 | -1, level: number, until: number): number => {
      let i = from;
      while (pts[i + dir] && (dir < 0 || pts[i + dir].t <= until) && pts[i + dir].u > level) i += dir;
      const a = pts[i], b = pts[i + dir];
      return !b || a.u === b.u ? a.t : a.t + (b.t - a.t) * clamp((a.u - level) / (a.u - b.u), 0, 1);
    };
    const backSize = this.peak.u - last.u;
    const a15 = cross(top, -1, this.base + 0.15 * size, 0), b15 = cross(top, 1, last.u + 0.15 * backSize, last.t);
    // The far end can be a long pause with small wobbles, so look for the first time it got there and the last time it was there.
    let first = top, final = top;
    for (let i = top; i >= 0 && pts[i].t >= a15; i--) if (pts[i].u >= this.base + 0.85 * size) first = i;
    for (let i = top; i < pts.length && pts[i].t <= b15; i++) if (pts[i].u >= last.u + 0.85 * backSize) final = i;
    const a85 = cross(first, -1, this.base + 0.85 * size, 0), b85 = cross(final, 1, last.u + 0.85 * backSize, last.t);

    const away = this.phase(a15, a85, this.peak.t), back = this.phase(b85, b15, this.raw[this.raw.length - 1].t, this.peak.t);
    const start = away.from, end = Math.max(back.to, this.peak.t);
    // Quicker than this is tracking noise. Standing still for this long at the far end is no longer one repetition.
    if (end - start < 300 || b85 - a85 > 6000 || away.ms < QUICKEST || back.ms < QUICKEST) return null;
    const share = (from: number, to: number) => { const near = this.raw.filter((r) => r.t >= from && r.t <= to); return near.length > 0 && near.filter((r) => r.placed).length >= near.length / 2; };
    if (!share(start - 200, start + 100) || !share(end - 100, end + 200)) return null;
    const lines = pts.filter((p) => p.t >= start && p.t <= end && p.line !== null).map((p) => p.line!);
    return {
      // The middle of the time it was at the far end, which is steadier than the single furthest reading.
      start, peak: (away.to + back.from) / 2, end, size, awayMs: away.ms, backMs: back.ms,
      angle: this.turning(this.peak.t, clamp(0.12 * (end - start), 100, 250)), line: lines.length ? lines.sort((a, b) => a - b)[Math.floor((lines.length - 1) * 0.75)] : null, rest: last.u,
    };
  }

  /** How long one direction took. It starts and ends where the joint is slower than 15% of its fastest. */
  private phase(from: number, to: number, latest: number, earliest = -Infinity) {
    const w = clamp((to - from) * 0.4, 90, 260);
    let top = 0;
    for (let t = from; t <= to; t += 10) top = Math.max(top, Math.abs(this.slope(t, w)));
    const slow = top * 0.15, limit = Math.max(300, to - from);
    let a = from, b = to;
    while (a > Math.max(earliest, from - limit) && Math.abs(this.slope(a, w)) > slow) a -= 10;
    while (b < Math.min(latest, to + limit) && Math.abs(this.slope(b, w)) > slow) b += 10;
    // This leaves out the slow ends: nothing for someone who moves evenly, up to 22% for someone who starts and stops very softly.
    // Dividing by 0.87 puts the error in the middle, at 15% or less for one clean repetition.
    return { from: a, to: b, ms: (b - a) / 0.87 };
  }

  /** Degrees per millisecond around a moment, from a straight line through the readings nearby. */
  private slope(t: number, w: number): number {
    const near = this.near(t, w);
    if (near.length < 2) return 0;
    const mt = mean(near.map((r) => r.t)), ma = mean(near.map((r) => r.angle));
    let top = 0, bottom = 0;
    for (const r of near) { top += (r.t - mt) * (r.angle - ma); bottom += (r.t - mt) ** 2; }
    return bottom > 0 ? top / bottom : 0;
  }

  private near(t: number, w: number): Raw[] {
    const { raw } = this, found: Raw[] = [];
    for (let i = raw.length - 1; i >= 0 && raw[i].t >= t - w; i--) if (raw[i].t <= t + w) found.push(raw[i]);
    return found;
  }

  /** The angle at the turning point, from a curve through the readings around it, so that smoothing does not cut the top off. */
  private turning(t: number, w: number): number {
    const near = this.near(t, w), flat = this.before(t)!.angle;
    if (near.length < 4) return flat;
    // Least squares for a + b x + c x², with x between -1 and 1.
    const s = [0, 0, 0, 0, 0], y = [0, 0, 0];
    for (const r of near) {
      const x = (r.t - t) / w;
      for (let k = 0; k < 5; k++) s[k] += x ** k;
      for (let k = 0; k < 3; k++) y[k] += r.angle * x ** k;
    }
    const det = (m: number[]) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
    const d = det([s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]]);
    if (Math.abs(d) < 1e-6) return flat;
    const a = det([y[0], s[1], s[2], y[1], s[2], s[3], y[2], s[3], s[4]]) / d;
    return clamp(a, flat - 8, flat + 8);
  }

  /** The furthest this joint got around a moment, when it really moved there. For moves where either side counts. */
  furthest(t: number, w: number): { angle: number; size: number } | null {
    const near = this.points.filter((p) => Math.abs(p.t - t) <= w);
    if (!near.length) return null;
    const best = near.reduce((a, b) => (b.u > a.u ? b : a)), size = best.u - Math.min(...near.map((p) => p.u));
    return { angle: best.angle, size };
  }

  /** How much this joint moved between two moments, as a share of the full movement. Null when it was not seen. */
  moved(from: number, to: number): number | null {
    const a = this.before(from), b = this.before(to);
    return a && b ? b.u - a.u : null;
  }
}

/** Numbers for movements where left and right take turns. Each is null until enough was seen. */
export interface CycleNumbers {
  stepsPerMinute: number | null;
  /** How far the hip bends to lift each knee, in degrees. More is higher. */
  liftLeft: number | null;
  liftRight: number | null;
  /** Left and right apart, in degrees. */
  difference: number | null;
  /** Average lean of the body, in degrees forward from upright. */
  lean: number | null;
}

interface Step extends Stroke { side: Side }

/**
 * Counts any Move from camera frames. One instance for each set.
 * reps: one Rep each time. hold: one Rep for every five seconds held. cycle: one Rep for a left and a right step.
 * What was not seen is null, and what was not done in the right position is not counted.
 */
export class MoveCounter {
  private readonly sides: Record<Side, Follower>;
  private readonly both: Follower;
  private last = -Infinity;
  private lead = 0;
  private n = 0;
  private counted: { peak: number; length: number } | null = null;
  private piece: { from: number; good: number; points: Point[] } | null = null;
  private heldFrom: number | null = null;
  private steps: Step[] = [];
  private pending: Step | null = null;
  private leans: number[] = [];
  /** The arm or leg that did the last repetition, when only one side counts. */
  side: Side | null = null;

  /** `all` includes partial attempts. Only push-ups also have a separate form verdict. */
  constructor(readonly move: Move, private readonly all = false) {
    this.sides = { left: new Follower(move, all), right: new Follower(move, all) };
    this.both = new Follower(move, all);
  }

  /** How long the hold has lasted, in milliseconds. 0 when it is broken, and for other kinds of move. */
  get held(): number { return this.piece && this.heldFrom !== null ? Math.max(0, this.piece.good - this.heldFrom) : 0; }

  push(f: PoseFrame): Rep | null {
    if (!Number.isFinite(f.t) || f.t <= this.last) return null;
    const { move } = this, left = jointAngle(f, move.joint, 'left'), right = jointAngle(f, move.joint, 'right');
    const placed = inPosition(f, move.position);
    // Nothing useful in this frame. The gap it leaves is handled when the body is back.
    if (placed === null || (left === null && right === null)) return null;
    if (f.t - this.last > LOST && this.last !== -Infinity) this.forget();
    this.last = f.t;

    const lines = move.straight ? { left: lineOff(f, 'left'), right: lineOff(f, 'right') } : { left: null, right: null };
    const read = (side: Side, angle: number | null) => (angle === null ? null : this.sides[side].push({ t: f.t, angle, line: lines[side], placed }));
    const l = read('left', left), r = read('right', right);
    const seen = [left, right].filter((a) => a !== null), off = [lines.left, lines.right].filter((a) => a !== null);
    const near = nearness(f, 'left') - nearness(f, 'right');
    if (Number.isFinite(near)) this.lead += (near - this.lead) * 0.1;

    if (move.kind === 'cycle') {
      if (placed) { const lean = forwardLean(f); if (lean !== null) this.leans.push(lean); if (this.leans.length > 600) this.leans.shift(); }
      return this.step(l?.stroke ?? null, 'left') ?? this.step(r?.stroke ?? null, 'right');
    }
    const average = move.view === 'front' ? this.both.push({ t: f.t, angle: mean(seen), line: off.length ? mean(off) : null, placed }) : null;
    const nearSide: Side = this.lead >= 0 ? 'left' : 'right';
    if (move.kind === 'hold') {
      let rep: Rep | null = null;
      for (const p of (average ?? (nearSide === 'left' ? l ?? r : r ?? l))?.points ?? []) rep = this.hold(p) ?? rep;
      return rep;
    }
    if (move.sides === 'either') return this.either(l?.stroke ?? null, 'left') ?? this.either(r?.stroke ?? null, 'right');
    const stroke = average ? average.stroke : nearSide === 'left' ? (left === null ? r : l)?.stroke : (right === null ? l : r)?.stroke;
    if (!stroke) return null;
    // Both sides have to do it. Walking past the camera also bends one knee.
    for (const s of ['left', 'right'] as const) {
      const moved = this.sides[s].moved(stroke.start, stroke.peak);
      if (moved !== null && moved < 0.25 * stroke.size) return null;
    }
    return this.count(stroke, stroke.angle);
  }

  /** The numbers for running and other left-right movements. */
  cycle(): CycleNumbers {
    const { steps } = this, enough = steps.length >= 4;
    const lift = (side: Side) => { const s = steps.filter((x) => x.side === side).slice(-8); return enough && s.length > 1 ? 180 - mean(s.map((x) => x.angle)) : null; };
    const gaps = steps.slice(1).map((s, i) => s.peak - steps[i].peak).sort((a, b) => a - b), a = lift('left'), b = lift('right');
    return {
      stepsPerMinute: enough ? 60_000 / mean(gaps.slice(Math.floor(gaps.length * 0.25), Math.ceil(gaps.length * 0.75))) : null,
      liftLeft: a, liftRight: b, difference: a !== null && b !== null ? Math.abs(a - b) : null,
      lean: enough && this.leans.length > 10 ? mean(this.leans) : null,
    };
  }

  /** The body was gone for a while. Finished repetitions stay counted, the one under way does not. */
  private forget() {
    this.sides.left.reset(); this.sides.right.reset(); this.both.reset();
    this.piece = null; this.heldFrom = null; this.pending = null; this.steps = []; this.leans = [];
  }

  private count(s: Stroke, angle: number): Rep | null {
    // The near side can change in the middle of a repetition, and two arms can do one together. Count it once.
    if (this.counted && Math.abs(s.peak - this.counted.peak) < 0.35 * Math.min(this.counted.length, s.end - s.start)) return null;
    this.counted = { peak: s.peak, length: s.end - s.start };
    const down = this.move.first === 'down';
    const rep = this.rep(s.start, s.peak, s.end, angle, s.line, down ? s.awayMs : s.backMs, down ? s.backMs : s.awayMs);
    // A squat, pull-up or other partial gets the cue from its own rule. A
    // push-up verdict would give a squat an arm cue or credit a missing sensor.
    if (!this.all || this.move.position !== 'faceDown' || this.move.joint !== 'elbow') return rep;
    const far = (angle - this.move.rest) / (this.move.turn - this.move.rest || 1);
    return { ...rep, flaw: far < SHALLOW ? (far < 0.45 ? 'Only a little way down' : 'Half way down') : s.rest > BENT ? 'Arms not straight at the top' : null };
  }

  private rep(start: number, bottom: number, end: number, lowAngle: number, line: number | null, downMs: number | null, upMs: number | null): Rep {
    return { n: ++this.n, start, bottom, end, seenBy: 'camera', lowAngle, lineOff: this.move.straight ? line : null, downMs, upMs, shake: null, headTilt: null };
  }

  private either(s: Stroke | null, side: Side): Rep | null {
    if (!s) return null;
    const other = this.sides[side === 'left' ? 'right' : 'left'].furthest(s.peak, 0.3 * (s.end - s.start));
    const further = other !== null && other.size > s.size;
    const rep = this.count(s, further ? other.angle : s.angle);
    if (rep) this.side = further ? (side === 'left' ? 'right' : 'left') : side;
    return rep;
  }

  private hold(p: Point): Rep | null {
    const { move } = this;
    const good = p.placed && Math.abs(p.angle - move.turn) <= 25 && (!move.straight || (p.line !== null && p.line < 35));
    if (!good) {
      // A short wobble does not end a hold.
      if (this.piece && p.t - this.piece.good > 400) { this.piece = null; this.heldFrom = null; }
      return null;
    }
    this.heldFrom ??= p.t;
    this.piece ??= { from: p.t, good: p.t, points: [] };
    this.piece.good = p.t;
    this.piece.points.push(p);
    const { from, points } = this.piece;
    if (p.t - from < HOLD_PIECE) return null;
    this.piece = { from: p.t, good: p.t, points: [] };
    const lines = points.map((q) => q.line).filter((v) => v !== null);
    return this.rep(from, (from + p.t) / 2, p.t, mean(points.map((q) => q.angle)), lines.length ? Math.max(...lines) : null, null, null);
  }

  private step(s: Stroke | null, side: Side): Rep | null {
    if (!s) return null;
    const step = { ...s, side }, before = this.pending;
    // After a break, the rhythm starts again.
    if (this.steps.length && s.peak - this.steps[this.steps.length - 1].peak > 2500) this.steps = [];
    this.steps.push(step);
    this.steps.sort((a, b) => a.peak - b.peak);
    if (this.steps.length > 24) this.steps.shift();
    if (!before || before.side === side || s.peak - before.peak > 2500) { this.pending = step; return null; }
    this.pending = null;
    return this.rep(Math.min(before.start, s.start), (before.peak + s.peak) / 2, Math.max(before.end, s.end), (before.angle + s.angle) / 2, null, null, null);
  }
}
