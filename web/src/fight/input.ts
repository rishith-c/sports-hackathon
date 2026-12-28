import { type AirSample, tiltBetween } from '../head';
import { HitCounter } from '../hits';
import type { PoseFrame, Side } from '../types';
import { BoxingTracker } from './tracking';
import type { PunchKind } from './types';

/** What a real body, or a key, can do in the fight. Fight in rules.ts has exactly these. */
export interface Moves {
  swing(hand: Side, punch: PunchKind, strength?: number | null): boolean;
  sure(strength: number, punch?: PunchKind): boolean;
  guard(on: boolean): void;
  dodge(lean: number): boolean;
  walk(way: -1 | 0 | 1 | null): void;
}
/** What was really measured. Keys measure nothing. */
export interface Measured {
  punches: number;
  /** How fast the forearm turned at its fastest, in degrees a second. Never a force. */
  fastest: number | null;
  by: 'airpod' | 'camera' | 'both' | null;
  /** Punches by key. Nothing was measured of these. */
  keys: number;
}

/** How fast a punch has to be, in degrees a second: the least that counts, and what is as hard as it gets. The camera rounds off a quick hand, so it reads lower. Set with made-up punches. */
const SPEED = { airpod: { least: 260, top: 1000 }, camera: { least: 300, top: 760 } } as const;
type By = keyof typeof SPEED;
/** Both sensors can feel the same punch. */
const SAME_MS = 200;
/** Keys have no speed, so each key has its own strength, and a hard punch leaves the hand busy for longer. */
const KEYS: Record<string, { hand: Side; punch: PunchKind; strength: number; rest: number }> = {
  KeyJ: { hand: 'left', punch: 'jab', strength: 0.34, rest: 340 }, KeyK: { hand: 'right', punch: 'cross', strength: 0.6, rest: 560 }, KeyL: { hand: 'left', punch: 'hook', strength: 0.85, rest: 900 },
};
/** The AirPod says guard: it barely turns for this long, held about as it was during the count. */
const STILL = { turn: 55, ms: 160, tilt: 45 };
/** Turns the AirPod in the fist, the camera and the keys into the moves of the fight. Every time is on the clock of performance.now(). */
export class FightInput {
  readonly measured: Measured = { punches: 0, fastest: null, by: null, keys: 0 };
  /** The hardest punch so far for each sensor. Whoever punches faster than expected must also punch faster for a big hit. */
  private best: Record<By, number> = { airpod: 0, camera: 0 };
  private to: Moves | null = null;
  private readonly air: HitCounter;
  private readonly camera = new BoxingTracker();
  private eye: HitCounter | null = null;
  private lastSwing = -Infinity;
  private lastPunch = -Infinity;
  private sparseAt = -Infinity;
  get tracking() { return this.camera.state; }
  /** The last punch, whoever felt it. */
  private last: { t: number; by: By | 'key' } = { t: -Infinity, by: 'key' };
  private n = 0;
  private airAt = -Infinity; private eyeAt = -Infinity;
  private up: AirSample | null = null; private stillFrom: number | null = null;
  private guards = { airpod: false, camera: false, key: false };
  private arrows = new Set<string>(); private keyRest = 0; private walked = -Infinity;
  /** False until the fight begins: punches in the air before it do not count. */
  counts = false;

  constructor() {
    this.air = new HitCounter('punch', { onHit: (h) => this.felt(h.t, 'airpod', null, h.speed) });
  }

  /** The next fight. The hardest punch stays known, the counted ones start again. */
  begin(to: Moves) {
    this.eye = null;
    this.lastSwing = this.lastPunch = this.sparseAt = -Infinity;
    this.lastCounted = null;
    this.last = { t: -Infinity, by: 'key' };
    this.to = to; this.counts = false; this.up = null; this.stillFrom = null; this.arrows.clear(); this.walked = -Infinity; this.keyRest = 0;
    Object.assign(this.measured, { punches: 0, fastest: null, by: null, keys: 0 } satisfies Measured);
    this.guards = { airpod: false, camera: false, key: false };
  }

  strength(speed: number, by: By): number {
    const { least, top } = SPEED[by], most = Math.max(top, 0.8 * this.best[by]);
    return Math.max(0.08, Math.min(1, (speed - least) / (most - least)));
  }

  /** The first news of a punch: the arm goes out now. The AirPod knows how hard only a moment later. */
  private felt(t: number, by: By, hand: Side | null, speed: number) {
    if (!this.counts || (t - this.last.t < SAME_MS && this.last.by !== by)) return;
    this.last = { t, by };
    this.n++;
    // One AirPod knows one hand and not which punch it was. The picture shows a cross, and now and then a hook.
    if (by === 'airpod') this.to?.swing('right', this.n % 3 ? 'cross' : 'hook', null);
    else this.to?.swing(hand ?? 'right', hand === 'left' ? 'jab' : 'cross', this.strength(speed, by));
  }

  private counted(speed: number, by: By, at: number) {
    this.best[by] = Math.max(this.best[by], speed);
    if (!this.counts) return;
    const m = this.measured, twice = this.lastCounted && this.lastCounted.by !== by && Math.abs(at - this.lastCounted.at) < SAME_MS;
    if (!twice) { m.punches++; this.lastCounted = { at, by }; }
    // The AirPod is the better sensor: its number replaces what the camera read.
    m.fastest = Math.max(m.fastest ?? 0, speed);
    m.by = m.by && m.by !== by ? 'both' : by;
  }
  private lastCounted: { at: number; by: By } | null = null;

  airpod(s: AirSample) {
    this.airAt = s.t;
    const rep = this.air.air(s);
    if (rep?.handSpeed) {
      // Before counted(), or a record punch would be measured against itself.
      if (this.counts && this.last.by === 'airpod') this.to?.sure(this.strength(rep.handSpeed, 'airpod'));
      this.counted(rep.handSpeed, 'airpod', rep.bottom);
    }
    // The guard: still, and held up as during the count.
    if (s.turn > STILL.turn) this.stillFrom = null; else this.stillFrom ??= s.t;
    const still = this.stillFrom !== null && s.t - this.stillFrom >= STILL.ms;
    if (still && (!this.counts || !this.up)) this.up = s;
    // In an ear it is nearly always still. While the camera sees the player, only an AirPod that felt a punch is known to be in a fist.
    const inFist = this.best.airpod > 0 || s.t - this.eyeAt > 600;
    this.cover('airpod', still && inFist && this.counts && !!this.up && tiltBetween(s, this.up) < STILL.tilt);
  }

  private lost() {
    this.eye = null;
    this.eyeAt = -Infinity;
    this.camera.reset();
    this.cover('camera', false);
  }

  body(f: PoseFrame | null) {
    if (!f) { this.lost(); return; }
    if (!Number.isFinite(f.t) || f.t <= this.eyeAt) return;
    if (this.eyeAt !== -Infinity && f.t - this.eyeAt > 250) this.lost();
    const motion = this.camera.push(f);
    if (!motion) { this.lost(); return; }
    this.eyeAt = f.t;
    this.cover('camera', this.tracking.guarding);
    if (motion.dodge && this.counts) this.to?.dodge(motion.dodge);
    if (!motion.arms) { this.eye = null; return; }

    // A slow camera can cross the 110 ms window of the regular counter.
    // Keep the same hit from triggering twice as the frame rate changes.
    const hit = motion.swing;
    if (hit && hit.t - this.lastSwing >= SAME_MS && hit.t - this.lastPunch >= SAME_MS) {
      this.sparseAt = this.lastSwing = this.lastPunch = hit.t;
      this.felt(hit.t, 'camera', hit.side, hit.speed);
      this.counted(hit.speed, 'camera', hit.t);
    }
    this.eye ??= new HitCounter('punch', { onHit: (h) => {
      if (h.t - this.sparseAt < SAME_MS) return;
      this.lastSwing = h.t;
      this.felt(h.t, 'camera', h.hand, h.speed);
    } });
    const rep = this.eye.push(motion.frame);
    if (rep?.handSpeed && rep.bottom - this.sparseAt >= SAME_MS) {
      this.lastPunch = rep.bottom;
      this.counted(rep.handSpeed, 'camera', rep.bottom);
    }
  }

  /** Whether the key belongs to the fight. */
  owns(code: string): boolean { return code in KEYS || code === 'Space' || code.startsWith('Arrow'); }
  /** A key goes down or up. Not for the repeats of a key that is held. */
  key(code: string, down: boolean, now = performance.now()): boolean {
    const k = KEYS[code];
    if (k) {
      if (down && this.counts && now >= this.keyRest && this.to?.swing(k.hand, k.punch, k.strength)) { this.keyRest = now + k.rest; this.last = { t: now, by: 'key' }; this.measured.keys++; }
      return true;
    }
    if (code === 'Space') { this.cover('key', down); return true; }
    if (code === 'ArrowDown' || code === 'ArrowUp') { if (down && this.counts) this.to?.dodge(0); return true; }
    if (code !== 'ArrowLeft' && code !== 'ArrowRight') return false;
    if (down) this.arrows.add(code); else this.arrows.delete(code);
    this.walked = now;
    const way = Number(this.arrows.has('ArrowRight')) - Number(this.arrows.has('ArrowLeft'));
    this.to?.walk(way as -1 | 0 | 1);
    return true;
  }

  /** The page lost the keys, so none of them is down any more. */
  letGo() { this.cover('key', false); this.arrows.clear(); }

  /** Call it now and then: a sensor that went silent guards nothing, and a second after the last arrow he walks by himself again. */
  tick(now: number) {
    if (now - this.airAt > 600) this.cover('airpod', false);
    if (this.tracking.seen && now - this.eyeAt > 400) this.lost();
    if (this.walked > 0 && !this.arrows.size && now - this.walked > 1000) { this.walked = -Infinity; this.to?.walk(null); }
  }
  private cover(by: keyof FightInput['guards'], on: boolean) {
    if (this.guards[by] === on) return;
    this.guards[by] = on;
    this.to?.guard(Object.values(this.guards).some(Boolean));
  }
}
