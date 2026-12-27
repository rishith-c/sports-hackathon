import type { HeadSample, Rep } from './contract';
import { jointAngle } from './moves/body';
import { J, sideJoints, type HandSample, type PoseFrame, type Side } from './types';

/**
 * Counts hits of the hand: soft pickleball shots ("dinks") and boxing punches.
 * The best sensor is one AirPod under a wristband on the hitting arm. Without it the tracked forearm is used, and the rep says seenBy 'camera'.
 * What is measured is how fast the forearm turns, in degrees a second. It is never the speed of a ball or the force of a punch.
 */
export type HitKind = 'dink' | 'punch';

/** Said on screen when no AirPod on the hand was heard. */
export const CAMERA_ONLY = 'Camera only. An AirPod under a wristband on your hitting arm measures it better.';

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
  private burst: Found & { loud: number } | null = null;
  private last: Found | null = null;
  constructor(private readonly kind: HitKind, private readonly least: number = LIMITS[kind].least) {}

  push({ t, speed }: HandSample): Found | null {
    const { quietMs, longest, apart } = LIMITS[this.kind];
    if (!Number.isFinite(speed) || !Number.isFinite(t)) return null;
    let b = this.burst;
    if (!b) {
      if (speed > REST) this.burst = { at: t, start: t, end: t, loud: t, speed };
      return null;
    }
    if (t - b.loud > 600) { this.burst = null; return null; }
    if (speed > b.speed) { b.speed = speed; b.at = t; }
    if (speed > Math.max(REST, 0.35 * b.speed)) { b.loud = t; b.end = t; return null; }
    if (t - b.loud < quietMs) return null;
    this.burst = null;
    const { last } = this;
    if (b.speed < this.least || b.end - b.start > longest) return null;
    if (last && (b.at - last.at < apart || (this.kind === 'punch' && b.at - last.at < COMING_BACK.ms && b.speed < COMING_BACK.share * last.speed))) return null;
    return this.last = { at: b.at, start: b.start, end: b.end, speed: b.speed };
  }
}

type V3 = [number, number, number];
const at = (f: PoseFrame, i: number): V3 => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const far = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const clear = (f: PoseFrame, ...points: number[]) => points.every((i) => (f.picture?.[i * 3 + 2] ?? 1) >= 0.5 && at(f, i).every(Number.isFinite));

/** A tracked point jumps about, so the turn is a straight line fitted through this much film. It rounds off the top of a quick hit: the camera reads lower than an AirPod. */
const FILM_MS = { dink: 180, punch: 110 } as const;
/** A tracked arm is never quite still, so the camera needs a clearer hit than the AirPod does. */
const LEAST_SEEN = { dink: 140, punch: 330 } as const;

/** How fast one forearm turns in the tracked body. For a punch only the way out counts: the camera can tell it from the way back. */
class Arm {
  private was: { t: number; way: V3; reach: number }[] = [];
  readonly finder: HitFinder;
  constructor(private readonly kind: HitKind, readonly side: Side) { this.finder = new HitFinder(kind, LEAST_SEEN[kind]); }

  push(f: PoseFrame): Found | null {
    const s = sideJoints(this.side);
    if (!clear(f, s.shoulder, s.elbow, s.wrist)) return null;
    const e = at(f, s.elbow), w = at(f, s.wrist), l = far(e, w);
    if (l < 0.05) return null;
    this.was = [...this.was.filter((p) => f.t - p.t < FILM_MS[this.kind]), { t: f.t, way: [0, 1, 2].map((k) => (w[k] - e[k]) / l) as V3, reach: far(w, at(f, s.shoulder)) }];
    const { was } = this, n = was.length;
    if (n < 3) return null;
    const mean = was.reduce((a, p) => a + p.t, 0) / n, spread = was.reduce((a, p) => a + (p.t - mean) ** 2, 0);
    const slope = (of: (p: (typeof was)[number]) => number) => (was.reduce((a, p) => a + (p.t - mean) * of(p), 0) / spread) * 1000;
    const speed = Math.hypot(...[0, 1, 2].map((k) => slope((p) => p.way[k]))) * (180 / Math.PI);
    return this.finder.push({ t: mean, speed: this.kind === 'punch' && slope((p) => p.reach) <= 0 ? 0 : speed });
  }
}

const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const off = (value: number, usual: number) => (Math.abs(value - usual) / usual) * 100;

/** How long to wait for the hand to come back by the chin. Later than this it was not brought back. */
const GUARD_MS = 650;
/** By the chin: this far from the nose, for a trunk of half a metre. */
const BY_CHIN = 0.27;

/** Same use as MoveCounter: every tracked frame in, a finished rep out. The AirPod's samples go in beside it. */
export class HitCounter {
  readonly held = 0;
  private readonly arms: Arm[];
  private readonly wrist: HitFinder;
  private heard: HandSample[] = [];
  private frames: PoseFrame[] = [];
  private waiting: (Found & { by: 'camera' | 'airpods'; side?: Side })[] = [];
  private hits: { at: number; speed: number }[] = [];
  private n = 0;

  constructor(private readonly kind: HitKind) {
    this.arms = [new Arm(kind, 'left'), new Arm(kind, 'right')];
    this.wrist = new HitFinder(kind);
  }

  /** One AirPod reading: `turn` is how fast it turns. */
  air(s: Pick<HeadSample, 't' | 'turn'>) {
    if (this.heard.length && s.t <= this.heard[this.heard.length - 1].t) return;
    const sample = { t: s.t, speed: s.turn }, hit = this.wrist.push(sample);
    this.heard.push(sample);
    while (this.heard[0].t < s.t - 5000) this.heard.shift();
    if (hit) this.waiting.push({ ...hit, by: 'airpods' });
  }

  push(f: PoseFrame): Rep | null {
    this.frames.push(f);
    while (this.frames[0].t < f.t - 3000) this.frames.shift();
    for (const arm of this.arms) { const hit = arm.push(f); if (hit) this.waiting.push({ ...hit, by: 'camera', side: arm.side }); }
    this.waiting.sort((a, b) => a.at - b.at);
    // An AirPod's news comes later than the picture, so a hit the camera saw waits for it a moment.
    const next = this.waiting[0];
    if (!next || f.t < next.at + 350) return null;
    const arm = this.kind === 'punch' ? this.punch(next) : null;
    // A punch is told as soon as the hand is home. A hand that stays out is waited for.
    if (this.kind === 'punch' && (arm?.guard ?? GUARD_MS) >= GUARD_MS && f.t < next.at + GUARD_MS + 120) return null;
    this.waiting.shift();
    const before = this.hits[this.hits.length - 1], { apart } = LIMITS[this.kind];
    if (next.by === 'camera' && this.onHand(next)) return null;
    if (before && next.at - before.at < apart) return null;
    return this.rep(next, arm);
  }

  /** The AirPod is on a hand that hits, so it decides. In a case, an ear or on the other arm it barely turned while the camera saw a hit. */
  private onHand(hit: Found): boolean {
    const near = this.heard.filter((s) => Math.abs(s.t - hit.at) < 350);
    return near.length > 5 && Math.max(...near.map((s) => s.speed)) > Math.max(REST, 0.4 * hit.speed);
  }

  private rep(hit: HitCounter['waiting'][number], arm: { elbow: number | null; guard: number | null } | null): Rep {
    const { hits } = this, before = hits[hits.length - 1], gaps = hits.slice(1).map((h, i) => h.at - hits[i].at).slice(-5);
    const gapMs = before ? hit.at - before.at : null;
    const rep: Rep = {
      n: ++this.n, start: hit.start, bottom: hit.at, end: Math.max(hit.end, hit.at), seenBy: hit.by === 'camera' ? 'camera' : arm ? 'both' : 'airpods',
      lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null,
      handSpeed: hit.speed, speedOff: hits.length ? off(hit.speed, middle(hits.slice(-5).map((h) => h.speed))) : null,
      gapMs, beatOff: gapMs !== null && gaps.length ? off(gapMs, middle(gaps)) : null,
      elbowAngle: arm?.elbow ?? null, guardMs: arm?.guard ?? null,
    };
    hits.push({ at: hit.at, speed: hit.speed });
    if (hits.length > 8) hits.shift();
    return rep;
  }

  /** The arm at its furthest reach, and how long the hand took to come back by the chin. Null when the camera did not see that arm. */
  private punch(hit: HitCounter['waiting'][number]): { elbow: number | null; guard: number | null } | null {
    const reach = (f: PoseFrame, side: Side) => { const s = sideJoints(side); return clear(f, s.shoulder, s.elbow, s.wrist) ? far(at(f, s.shoulder), at(f, s.wrist)) : 0; };
    const near = this.frames.filter((f) => f.t > hit.at - 200 && f.t < hit.at + 300);
    const best = (side: Side) => near.reduce<{ f: PoseFrame | null; r: number }>((b, f) => { const r = reach(f, side); return r > b.r ? { f, r } : b; }, { f: null, r: 0 });
    const sides = (hit.side ? [hit.side] : ['left', 'right'] as const).map((side) => ({ side, ...best(side) })), out = sides.reduce((a, b) => (b.r > a.r ? b : a));
    if (!out.f) return null;
    const { side, f: furthest } = out, wrist = sideJoints(side).wrist;
    const back = this.frames.filter((f) => f.t > furthest.t && f.t <= furthest.t + GUARD_MS);
    const seen = back.filter((f) => clear(f, wrist, J.nose, J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip));
    const home = seen.find((f) => {
      const [ls, rs, lh, rh] = [J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip].map((i) => at(f, i));
      const trunk = far([(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2, (ls[2] + rs[2]) / 2], [(lh[0] + rh[0]) / 2, (lh[1] + rh[1]) / 2, (lh[2] + rh[2]) / 2]);
      return far(at(f, wrist), at(f, J.nose)) < BY_CHIN * (trunk / 0.5);
    });
    return { elbow: jointAngle(furthest, 'elbow', side), guard: home ? home.t - furthest.t : seen.length * 2 > back.length && back.length > 5 ? GUARD_MS : null };
  }
}
