import type { AirSample } from '../head';
import { tiltBetween } from '../head';
import { J, type PoseFrame } from '../types';

/** Twenty seconds on one leg, AirPods in the ears. Fewer degrees is steadier. It is the head that is measured, not the whole body. */
export const HOLD_MS = 20_000;
/** Time to find the balance first. */
const SETTLE_MS = 3000;
/** Further than this from the middle, in degrees, or bouncing more than this over a second, in g, the player has stopped balancing. */
const FALL = 20, BOUNCE = 0.1;
/** A lifted foot is at least this far above the other one, in metres. The camera may miss it for this long, in milliseconds. */
const LIFTED = 0.12, FOOT_DOWN_MS = 400;

export interface BalanceState {
  phase: 'settle' | 'hold' | 'done' | 'stopped';
  /** Seconds held so far, up to 20. */
  seconds: number;
  /** Average distance of the head from its own middle, in degrees. Null in the first second. */
  sway: number | null;
  /** Where the head is now, in degrees from the middle: x to the side, y forward and back. For a dot on the screen. */
  x: number;
  y: number;
  why: 'foot' | 'moved' | 'lost' | null;
}

export class Balance {
  private from: number | null = null;
  private last: AirSample | null = null;
  private all: AirSample[] = [];
  private footUp: number | null = null;
  state: BalanceState = { phase: 'settle', seconds: 0, sway: null, x: 0, y: 0, why: null };

  push(s: AirSample): BalanceState {
    const { state, last } = this;
    if (state.phase === 'done' || state.phase === 'stopped') return state;
    this.last = s;
    this.from ??= s.t;
    if (last && (s.t - last.t > 1000 || (s.bud && last.bud && s.bud !== last.bud))) return this.end('lost');
    this.all.push(s);
    const hold = s.t - this.from - SETTLE_MS;
    if (hold < 0) { while (this.all[0].t < s.t - 1000) this.all.shift(); return state; }
    const n = this.all.length, middle = { pitch: this.all.reduce((a, v) => a + v.pitch, 0) / n, roll: this.all.reduce((a, v) => a + v.roll, 0) / n };
    const second = this.all.filter((v) => v.t > s.t - 1000);
    if (tiltBetween(s, middle) > FALL || second.reduce((a, v) => a + Math.abs(v.up), 0) / second.length > BOUNCE) return this.end('moved');
    const sway = Math.sqrt(this.all.reduce((a, v) => a + tiltBetween(v, middle) ** 2, 0) / n);
    return this.state = { phase: hold >= HOLD_MS ? 'done' : 'hold', seconds: Math.min(HOLD_MS, hold) / 1000, sway: hold > 1000 ? Math.round(sway * 10) / 10 : null, x: s.roll - middle.roll, y: s.pitch - middle.pitch, why: null };
  }

  /** The camera, when it is there: AirPods cannot feel that the other foot came down softly. */
  see(f: PoseFrame): BalanceState {
    const clear = [J.leftAnkle, J.rightAnkle].every((i) => (f.picture?.[i * 3 + 2] ?? 1) >= 0.5);
    if (clear && Math.abs(f.joints[J.leftAnkle * 3 + 1] - f.joints[J.rightAnkle * 3 + 1]) > LIFTED) this.footUp = f.t;
    if (this.state.phase === 'hold' && clear && this.footUp !== null && f.t - this.footUp > FOOT_DOWN_MS) return this.end('foot');
    return this.state;
  }

  private end(why: BalanceState['why']): BalanceState { return this.state = { ...this.state, phase: 'stopped', why }; }
}
