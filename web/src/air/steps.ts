import type { AirSample } from '../head';

/** Steps a minute while running on the spot, from how often the bounce repeats. AirPods in the ears or at the waist. */

const WINDOW = 4000, STEP = 40;
/** Slowest and quickest running, in steps a minute, and the least bounce, in g. Walking bounces under half of that. */
const SLOW = 120, FAST = 250, BOUNCE = 0.35;
/** How well the bounce has to match itself one step later. 1 is exactly. */
const MATCH = 0.5;

export class StepRate {
  private seen: AirSample[] = [];

  /** Steps a minute over the last four seconds, or null while nobody is running steadily. */
  push(s: AirSample): number | null {
    const last = this.seen[this.seen.length - 1];
    if (last && (s.t - last.t > 250 || s.t <= last.t)) this.seen = [];
    this.seen.push(s);
    while (this.seen[0].t < s.t - WINDOW - 200) this.seen.shift();
    if (s.t - this.seen[0].t < WINDOW) return null;

    // Even steps in time, also where readings were lost.
    const v: number[] = [];
    for (let t = s.t - WINDOW, i = 0; t <= s.t; t += STEP) {
      while (this.seen[i + 1].t < t) i++;
      const a = this.seen[i], b = this.seen[i + 1];
      v.push(a.up + ((b.up - a.up) * (t - a.t)) / (b.t - a.t));
    }
    const mean = v.reduce((a, b) => a + b, 0) / v.length, x = v.map((y) => y - mean), size = x.reduce((a, b) => a + b * b, 0) / x.length;
    if (Math.sqrt(size) < BOUNCE) return null;
    const match = (lag: number) => { let sum = 0; for (let i = lag; i < x.length; i++) sum += x[i] * x[i - lag]; return sum / (x.length - lag) / size; };
    /** The best place near a lag, finer than one reading. */
    const top = (near: number) => {
      let at = Math.round(near);
      for (const l of [at - 1, at + 1]) if (match(l) > match(at)) at = l;
      const [a, b, c] = [match(at - 1), match(at), match(at + 1)], bend = a - 2 * b + c;
      return at + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0);
    };
    let best = 0;
    const lags: number[] = [];
    for (let l = Math.floor(60_000 / FAST / STEP); l <= 60_000 / SLOW / STEP; l++) { lags.push(l); best = Math.max(best, match(l)); }
    // Left and right feet differ, so two steps match better than one: take the shortest that is nearly as good. It has to be a
    // real peak. A slow squat matches itself a moment later too, but only less and less.
    const step = lags.find((l) => match(l) > 0.75 * best && match(l) >= match(l + 1) && match(l) >= match(l - 1));
    if (best < MATCH || step === undefined) return null;
    let beat = top(step);
    // The same bounce two and four steps later makes it finer.
    for (const n of [2, 4]) beat = top(beat * n) / n;
    const rate = 60_000 / (beat * STEP);
    return rate >= SLOW && rate <= FAST ? Math.round(rate) : null;
  }

  reset() { this.seen = []; }
}
