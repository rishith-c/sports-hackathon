import type { HeadSample, Punch, Rep } from './contract';
import { jointAngle } from './moves/body';
import { J, sideJoints, type HandSample, type PoseFrame, type Side } from './types';

/**
 * Counts hits of the hand: soft pickleball shots ("dinks") and boxing punches.
 * The best sensor is one AirPod in the hitting hand, or under a wristband on that arm. Without it the tracked forearm is used, and the rep says seenBy 'camera'.
 * What is measured is how fast the forearm turns, in degrees a second. It is never the speed of a ball or the force of a punch.
 */
export type HitKind = 'dink' | 'punch';

/** Said on screen when no AirPod on the hand was heard. */
export const CAMERA_ONLY = 'Camera only. An AirPod in your hitting hand measures the speed better.';

interface Found { at: number; start: number; end: number; speed: number }

/** A hit is a burst of turning. Starting values chosen with made-up hits, not yet checked on real people. */
const LIMITS = {
  // A dink: swing back, forward and home again are one hit, with a short rest after it. Walking swings the arm just as fast, but without a rest.
  dink: { least: 110, quietMs: 320, longest: 2300, apart: 700 },
  // A punch: out and back. Its way back is part of it, also when it comes a little late.
  punch: { least: 330, quietMs: 70, longest: 1100, apart: 420 },
} as const;
/** Slower than this is a hand at rest, in degrees a second. */
const REST = 60;
/** After a punch, a slower burst within this time is the hand coming back. */
const COMING_BACK = { ms: 750, share: 0.75 };

/** Finds hits in the turning speed of one hand. The camera gives it only the way out of a punch. */
export class HitFinder {
  private burst: Found & { loud: number; told: boolean; counted?: boolean } | null = null;
  private last: Found | null = null;
  private told = -Infinity;
  /** `now` is called while the hit is still under way, for the sound and the flash. It is not a count: starting to walk can set it off too. */
  constructor(private readonly kind: HitKind, private readonly least: number = LIMITS[kind].least, private readonly now?: (t: number, speed: number) => void) {}

  push({ t, speed }: HandSample): Found | null {
    const { quietMs, longest, apart } = LIMITS[this.kind];
    if (!Number.isFinite(speed) || !Number.isFinite(t)) return null;
    let b = this.burst;
    if (!b) {
      if (speed > REST) this.burst = { at: t, start: t, end: t, loud: t, speed, told: false };
      return null;
    }
    if (t - b.loud > 600) { this.burst = null; return null; }
    if (speed > b.speed) { b.speed = speed; b.at = t; }
    // Nearly as fast as the last one, or past its top: this is a hit.
    if (!b.told && b.at - this.told > apart && (speed >= Math.max(1.25 * this.least, 0.7 * (this.last?.speed ?? 0)) || (b.speed >= this.least && speed < 0.8 * b.speed))) {
      b.told = true;
      this.told = t;
      this.now?.(t, b.speed);
    }
    if (speed > Math.max(REST, 0.35 * b.speed)) { b.loud = t; b.end = t; }
    const { last } = this, over = t - b.loud >= quietMs;
    if (over) this.burst = null;
    // A punch counts right after its fastest moment. A dink swings back first, so it needs its end.
    if (b.counted || !(over || (this.kind === 'punch' && speed < 0.8 * b.speed))) return null;
    if (b.speed < this.least || b.end - b.start > longest) return null;
    if (last && (b.at - last.at < apart || (this.kind === 'punch' && b.at - last.at < COMING_BACK.ms && b.speed < COMING_BACK.share * last.speed))) return null;
    b.counted = true;
    return this.last = { at: b.at, start: b.start, end: b.end, speed: b.speed };
  }
}

type V3 = [number, number, number];
const at = (f: PoseFrame, i: number): V3 => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const far = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const clear = (f: PoseFrame, ...points: number[]) => points.every((i) => (f.picture?.[i * 3 + 2] ?? 1) >= 0.5 && at(f, i).every(Number.isFinite));

/** Inside the picture. Outside it the tracker makes up where a hand is, and that guess jumps about like a punch. */
const inside = (f: PoseFrame, ...points: number[]) => points.every((i) => { const y = f.picture?.[i * 3 + 1]; return y === undefined || (y > 0 && y < 1 && f.picture![i * 3] > 0); });
/** How far down the trunk a hand is: 0 at the shoulder, 1 at the hip. A punch goes out near the shoulders, hands in the lap or on the keys are far below. */
const down = (f: PoseFrame, side: Side) => {
  const s = sideJoints(side), a = at(f, s.shoulder), b = at(f, s.hip), w = at(f, s.wrist), long = far(a, b) ** 2;
  return long > 0 ? [0, 1, 2].reduce((sum, k) => sum + (w[k] - a[k]) * (b[k] - a[k]), 0) / long : 0;
};
const TOO_LOW = 0.6;
/** A punch starts with the hand up by the face or the chest: this near the nose, in metres, and no longer ago than this. The arms of a jump come from the hips. */
const READY = 0.42, READY_MS = 600;

/** Nobody walks or jumps while he punches, or folds up. Hips that travel this far, in metres in this time, or a trunk nearer to flat than upright: then the arms only swing along. Hips that the camera does not see, as at a desk, say nothing. */
const TRAVEL = 0.16, TRAVEL_MS = 400, UPRIGHT = 0.6;
const between = (f: PoseFrame, a: number, b: number) => { const p = at(f, a), q = at(f, b); return p.map((v, k) => (v + q[k]) / 2) as V3; };
const busy = (frames: PoseFrame[], from: number, to: number) => {
  const seen = frames.filter((f) => f.t >= from && f.t <= to && clear(f, J.leftHip, J.rightHip) && inside(f, J.leftHip, J.rightHip));
  if (seen.length < 3) return false;
  const hips = seen.map((f) => between(f, J.leftHip, J.rightHip)), wide = (k: number) => Math.max(...hips.map((h) => h[k])) - Math.min(...hips.map((h) => h[k]));
  return Math.hypot(wide(0), wide(1)) > TRAVEL || seen.some((f, i) => { const top = between(f, J.leftShoulder, J.rightShoulder); return (top[1] - hips[i][1]) / (far(top, hips[i]) || 1) < UPRIGHT; });
};

/** A tracked point jumps about, so the turn is a straight line fitted through this much film. It rounds off the top of a quick hit: the camera reads lower than an AirPod. */
const FILM_MS = { dink: 180, punch: 110 } as const;
/** A tracked arm is never quite still, so the camera needs a clearer hit than the AirPod does. */
const LEAST_SEEN = { dink: 140, punch: 330 } as const;

/** How fast one forearm turns in the tracked body. For a punch only the way out counts: the camera can tell it from the way back. */
class Arm {
  private was: { t: number; way: V3; out: number }[] = [];
  private readyAt = -Infinity;
  readonly finder: HitFinder;
  constructor(private readonly kind: HitKind, readonly side: Side, now: (t: number, speed: number) => void) { this.finder = new HitFinder(kind, LEAST_SEEN[kind], now); }

  push(f: PoseFrame, busy = false): Found | null {
    const s = sideJoints(this.side);
    if (!clear(f, s.shoulder, s.elbow, s.wrist) || !inside(f, s.elbow, s.wrist)) { this.was = []; return null; }
    const e = at(f, s.elbow), w = at(f, s.wrist), l = far(e, w);
    if (l < 0.05) return null;
    this.was = [...this.was.filter((p) => f.t - p.t < FILM_MS[this.kind]), { t: f.t, way: [0, 1, 2].map((k) => (w[k] - e[k]) / l) as V3, out: far(w, at(f, J.nose)) }];
    const low = down(f, this.side) > TOO_LOW;
    if (!low && far(w, at(f, J.nose)) < READY) this.readyAt = f.t;
    const { was } = this, n = was.length;
    if (n < 3) return null;
    const mean = was.reduce((a, p) => a + p.t, 0) / n, spread = was.reduce((a, p) => a + (p.t - mean) ** 2, 0);
    const slope = (of: (p: (typeof was)[number]) => number) => (was.reduce((a, p) => a + (p.t - mean) * of(p), 0) / spread) * 1000;
    const speed = Math.hypot(...[0, 1, 2].map((k) => slope((p) => p.way[k]))) * (180 / Math.PI);
    return this.finder.push({ t: mean, speed: this.kind === 'punch' && (busy || slope((p) => p.out) <= 0 || low || f.t - this.readyAt > READY_MS) ? 0 : speed });
  }
}

const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const off = (value: number, usual: number) => (Math.abs(value - usual) / usual) * 100;

/** How long to wait for the hand to come back by the chin. Later than this it was not brought back. */
const GUARD_MS = 650;
/** By the chin: this far from the nose, for a trunk of half a metre. */
const BY_CHIN = 0.27;
/** Two hands can hit this soon after each other. Closer together, the camera and the AirPod saw the same hit. */
const SAME_MS = 180;
/** One foot is in front from this many metres on. */
const FEET_APART = 0.08;
/** Shoulder to shoulder, for a trunk of half a metre. The ruler for someone who sits, with the hips out of the picture. */
const SHOULDERS = 0.36;

/** A combination is given up this long after its call, plus some for each punch. */
const CALL_MS = 2600, EACH_MS = 500, BREATH_MS = 1200;

export interface HitOptions {
  /** The game scores the way back to the chin, so a punch is told a little later. */
  guard?: boolean;
  calls?: Punch[][];
  /** The moment a hand hits, before the hit is counted. */
  onHit?(hit: { t: number; speed: number; by: 'camera' | 'airpods'; hand: Side | null }): void;
  /** Time to say this combination out loud. */
  onCall?(call: { punches: Punch[]; words: string; t: number }): void;
}
interface Waiting extends Found { by: 'camera' | 'airpods'; side?: Side }
interface Look { side: Side; at: number; elbow: number | null; guard: number | null; punch: Punch | null }

/** Same use as MoveCounter: every tracked frame in, a finished rep out. The AirPod's samples go in beside it, or alone. */
export class HitCounter {
  readonly held = 0;
  private readonly arms: Arm[];
  private readonly wrist: HitFinder;
  private heard: HandSample[] = [];
  private frames: PoseFrame[] = [];
  private waiting: Waiting[] = [];
  /** When the AirPod felt a hit. */
  private felt: number[] = [];
  private hits: { at: number; speed: number; side: Side | null; end: number }[] = [];
  private n = 0;
  private answered = -Infinity;
  /** Which way the player looks, on the floor, and how far the left foot is in front of the right one. */
  private ahead: [number, number] | null = null;
  private lead = 0;
  /** False while the feet were never seen, as at a desk. Then the left hand jabs, as the lesson says. */
  private stood = false;
  private call: { punches: Punch[]; count: number; at: number; next: number } | null = null;
  private calls = 0;
  private quietUntil: number | null = null;

  constructor(private readonly kind: HitKind, private readonly o: HitOptions = {}) {
    this.arms = (['left', 'right'] as const).map((side) => new Arm(kind, side, (t, speed) => this.answer(t, speed, 'camera', side)));
    this.wrist = new HitFinder(kind, undefined, (t, speed) => this.answer(t, speed, 'airpods', null));
  }

  /** The camera and the AirPod both see the same hit. It is answered once, by whoever is first. */
  private answer(t: number, speed: number, by: 'camera' | 'airpods', hand: Side | null) {
    if (t - this.answered < SAME_MS) return;
    this.answered = t;
    this.o.onHit?.({ t, speed, by, hand });
  }

  /** One AirPod reading: `turn` is how fast it turns. Gives a rep only when the camera shows nobody. */
  air(s: Pick<HeadSample, 't' | 'turn'>): Rep | null {
    if (this.heard.length && s.t <= this.heard[this.heard.length - 1].t) return null;
    const sample = { t: s.t, speed: s.turn }, hit = this.wrist.push(sample);
    this.heard.push(sample);
    while (this.heard[0].t < s.t - 5000) this.heard.shift();
    if (hit) { this.waiting.push({ ...hit, by: 'airpods' }); this.felt = [...this.felt.slice(-8), hit.at]; }
    return this.sees(s.t) ? null : this.next(s.t);
  }

  push(f: PoseFrame): Rep | null {
    this.frames.push(f);
    while (this.frames[0].t < f.t - 3000) this.frames.shift();
    if (this.kind === 'punch') this.stance(f);
    const still = this.kind === 'punch' && busy(this.frames, f.t - TRAVEL_MS, f.t);
    for (const arm of this.arms) { const hit = arm.push(f, still); if (hit) this.waiting.push({ ...hit, by: 'camera', side: arm.side }); }
    return this.next(f.t);
  }

  private sees(t: number) { const { frames } = this; return frames.length > 0 && t - frames[frames.length - 1].t < 500; }

  private next(t: number): Rep | null {
    this.callOut(t);
    this.waiting.sort((a, b) => a.at - b.at);
    const hit = this.waiting[0];
    if (!hit) return null;
    // An AirPod's news comes later than the picture, so a hit the camera saw waits for it a moment.
    const { heard } = this, airpod = heard.length > 0 && t - heard[heard.length - 1].t < 1000;
    if (hit.by === 'camera' && airpod && t < hit.at + 350) return null;
    const look = this.kind === 'punch' && this.sees(t) ? this.look(hit, t) : null;
    if (look === 'wait') return null;
    // A hand that stays out is waited for, when the game scores it.
    if (this.o.guard && look && (look.guard ?? GUARD_MS) >= GUARD_MS && t < look.at + GUARD_MS + 40) return null;
    this.waiting.shift();
    if (hit.by === 'camera' && (this.onHand(hit) || (this.kind === 'punch' && busy(this.frames, hit.at - 300, hit.at + 100)))) return null;
    const side = hit.side ?? look?.side ?? null, near = this.hits.some((h) => hit.at - h.at < (h.side && side && h.side !== side ? SAME_MS : LIMITS[this.kind].apart));
    return near ? null : this.rep(hit, side, look);
  }

  /** The AirPod is on a hand that hits, so it decides. In a case, an ear or on the other arm it barely turned while the camera saw a hit. */
  private onHand(hit: Found): boolean {
    // Boxers have two hands: while one hits, the AirPod in the other one may be on its way home, just as fast.
    if (this.kind === 'punch') return this.felt.some((t) => Math.abs(t - hit.at) < SAME_MS);
    const near = this.heard.filter((s) => Math.abs(s.t - hit.at) < SAME_MS);
    return near.length > 3 && Math.max(...near.map((s) => s.speed)) > Math.max(REST, 0.4 * hit.speed);
  }

  private rep(hit: Waiting, side: Side | null, look: Look | null): Rep | null {
    const { hits, call } = this, before = hits[hits.length - 1], gaps = hits.slice(1).map((h, i) => h.at - hits[i].at).slice(-5);
    // Only an answer counts, and never one that started before the call.
    if (this.o.calls && (!call || hit.at < call.at)) return null;
    const gapMs = before ? hit.at - before.at : null, punch = look?.punch ?? null, asked = call?.punches[call.next];
    const rep: Rep = {
      n: ++this.n, start: hit.start, bottom: hit.at, end: Math.max(hit.end, hit.at, (before?.end ?? -Infinity) + 1),
      seenBy: hit.by === 'camera' ? 'camera' : look ? 'both' : 'airpods', hand: side, punch,
      lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null,
      handSpeed: hit.speed, speedOff: hits.length ? off(hit.speed, middle(hits.slice(-5).map((h) => h.speed))) : null,
      gapMs, beatOff: gapMs !== null && gaps.length ? off(gapMs, middle(gaps)) : null,
      elbowAngle: look?.elbow ?? null, guardMs: look?.guard ?? null,
      callMs: call && call.next === 0 ? hit.at - call.at : null, rightPunch: asked && punch ? (asked === punch ? 100 : 0) : null,
    };
    hits.push({ at: hit.at, speed: hit.speed, side, end: rep.end });
    if (hits.length > 8) hits.shift();
    if (call && ++call.next >= call.count) this.hangUp(hit.at);
    return rep;
  }

  private hangUp(t: number) { this.call = null; this.quietUntil = t + BREATH_MS; }

  private callOut(t: number) {
    const { calls } = this.o, { call } = this;
    if (!calls?.length) return;
    if (call) { if (t > call.at + CALL_MS + EACH_MS * call.count) this.hangUp(t); return; }
    this.quietUntil ??= t + BREATH_MS;
    if (t < this.quietUntil) return;
    // An AirPod knows one hand only, and not which punch it was. So without a camera only the number is called.
    const all = calls[this.calls++ % calls.length], punches = this.sees(t) ? all : [], count = punches.length || Math.min(2, all.length);
    this.call = { punches, count, at: t, next: 0 };
    this.o.onCall?.({ punches, words: punches.join(', ') || (count > 1 ? 'Punch twice' : 'Punch'), t });
  }

  /** Which way the player looks and which foot is in front. Slow on purpose: a cross turns the body, the stance stays. */
  private stance(f: PoseFrame) {
    const n = at(f, J.nose), l = at(f, J.leftEar), r = at(f, J.rightEar), x = n[0] - (l[0] + r[0]) / 2, z = n[2] - (l[2] + r[2]) / 2;
    if (clear(f, J.nose) && Number.isFinite(x + z)) this.ahead = this.ahead ? [this.ahead[0] * 0.95 + x * 0.05, this.ahead[1] * 0.95 + z * 0.05] : [x, z];
    const long = Math.hypot(...(this.ahead ?? [0, 0]));
    if (!this.ahead || long < 0.02 || !clear(f, J.leftAnkle, J.rightAnkle)) return;
    this.stood = true;
    const a = at(f, J.leftAnkle), b = at(f, J.rightAnkle);
    this.lead = this.lead * 0.95 + (((a[0] - b[0]) * this.ahead[0] + (a[2] - b[2]) * this.ahead[1]) / long) * 0.05;
  }

  /** The arm at its furthest reach, and how long the hand took to come back by the chin. Null when the camera did not see that arm. */
  private look(hit: Waiting, t: number): Look | 'wait' | null {
    const reach = (f: PoseFrame, side: Side) => { const s = sideJoints(side); return clear(f, s.shoulder, s.elbow, s.wrist) ? far(at(f, J.nose), at(f, s.wrist)) : null; };
    const near = this.frames.filter((f) => f.t > hit.at - 200 && f.t < hit.at + 300);
    const sides = (hit.side ? [hit.side] : ['left', 'right'] as const).map((side) => {
      const seen = near.map((f) => ({ f, r: reach(f, side) })).filter((p): p is { f: PoseFrame; r: number } => p.r !== null);
      const best = seen.reduce<{ f: PoseFrame; r: number } | null>((b, p) => (b && b.r >= p.r ? b : p), null);
      return { side, best, grew: best ? best.r - Math.min(...seen.filter((p) => p.f.t <= best.f.t).map((p) => p.r)) : 0 };
    }), out = sides.reduce((a, b) => (b.grew > a.grew ? b : a));
    if (!out.best) return null;
    const { side, best: { f: furthest } } = out, s = sideJoints(side);
    if (t < hit.at + 170 || (furthest.t > t - 60 && t < hit.at + 400)) return 'wait';
    const back = this.frames.filter((f) => f.t > furthest.t && f.t <= furthest.t + GUARD_MS);
    const seen = back.filter((f) => clear(f, s.wrist, J.nose, J.leftShoulder, J.rightShoulder));
    const home = seen.find((f) => {
      const [ls, rs, lh, rh] = [J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip].map((i) => at(f, i));
      const trunk = far([(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2, (ls[2] + rs[2]) / 2], [(lh[0] + rh[0]) / 2, (lh[1] + rh[1]) / 2, (lh[2] + rh[2]) / 2]);
      return far(at(f, s.wrist), at(f, J.nose)) < BY_CHIN * (clear(f, J.leftHip, J.rightHip) ? trunk / 0.5 : far(ls, rs) / SHOULDERS);
    });
    const elbow = jointAngle(furthest, 'elbow', side), late = t >= furthest.t + GUARD_MS;
    return { side, at: furthest.t, elbow, guard: home ? home.t - furthest.t : late && back.length > 5 && seen.length * 2 > back.length ? GUARD_MS : null, punch: this.name(furthest, near.filter((f) => f.t > hit.at - 60 && f.t < hit.at + 200 && reach(f, side) !== null), side) };
  }

  /** Jab, cross or hook. Null when the stance or the direction is not clear, or when it was none of them. */
  private name(furthest: PoseFrame, path: PoseFrame[], side: Side): Punch | null {
    const long = Math.hypot(...(this.ahead ?? [0, 0]));
    if (!this.ahead || long < 0.02) return null;
    const s = sideJoints(side), [x, z] = this.ahead.map((v) => v / long);
    /** How much of the forearm points ahead, and across the body. */
    const points = (f: PoseFrame) => { const e = at(f, s.elbow), w = at(f, s.wrist), l = far(e, w), a = w[0] - e[0], b = w[2] - e[2]; return { on: (a * x + b * z) / l, across: Math.abs(b * x - a * z) / l }; };
    // A hook goes round: the arm never gets long, and the forearm ends across the body.
    if (path.length > 2 && Math.max(...path.map((f) => jointAngle(f, 'elbow', side) ?? 180)) < 140 && Math.max(...path.map((f) => points(f).across)) > 0.65) return 'hook';
    if (points(furthest).on < 0.5 || (this.stood && Math.abs(this.lead) < FEET_APART)) return null;
    return (!this.stood || this.lead > 0) === (side === 'left') ? 'jab' : 'cross';
  }
}

/** The beat of a rally: shots a minute, and how far the gaps are off that beat on average, in percent. Null before the third shot. */
export function rally(reps: Pick<Rep, 'gapMs'>[]): { perMinute: number; off: number } | null {
  const gaps = reps.map((r) => r.gapMs).filter((g): g is number => g != null);
  if (gaps.length < 2) return null;
  const usual = middle(gaps);
  return { perMinute: 60_000 / usual, off: gaps.reduce((a, g) => a + off(g, usual), 0) / gaps.length };
}
