import type { HeadSample, Rep } from '../../../../web/src/contract';
import { tiltBetween } from '../../../../web/src/head';
import { sideJoints, type PoseFrame } from '../../../../web/src/types';
import { angle, at } from '../position';

/**
 * A stand-in for Aadi's web/src/reps.ts, with the same signatures as in AGENTS.md. Swap it when his lands and is better on
 * the same data. Counts push-ups and squats from the camera. The AirPods add shake and head tilt.
 * Both sides of the body must hold the measured side, see mirrored() in ../position.ts.
 */
interface Look { t: number; bend: number; height: number; line: number; level: boolean; foot: readonly [number, number, number] }

/** People ease in and out of a movement: the first 15% of the way takes about a quarter of the time. */
const EASE_IN = 0.25, EDGE = 0.15;

type P3 = readonly [number, number, number];
/** How far the hips are off the line from shoulder to ankle, in degrees, seen exactly from the side. Shoulders are wider than hips, and that must not count. */
function sag(shoulder: P3, hip: P3, ankle: P3): number {
  const dx = shoulder[0] - ankle[0], dz = shoulder[2] - ankle[2], long = Math.hypot(dx, dz);
  if (long < 0.1) return 0;
  const along = (p: P3) => ((p[0] - ankle[0]) * dx + (p[2] - ankle[2]) * dz) / long, h = along(hip);
  const front = Math.atan2(shoulder[1] - hip[1], long - h), back = Math.atan2(hip[1] - ankle[1], h);
  return (Math.abs(front - back) * 180) / Math.PI;
}

export class RepCounter {
  private seen: Look[] = [];
  private head: HeadSample[] = [];
  private down = false;
  private n = 0;

  constructor(readonly exercise: 'pushup' | 'squat') {}

  pushHead(s: HeadSample): void {
    this.head.push(s);
    while (this.head[0].t < s.t - 15_000) this.head.shift();
  }

  /** Returns a rep once, when it ends. */
  push(f: PoseFrame): Rep | null {
    const last = this.seen[this.seen.length - 1];
    if (last && f.t <= last.t) return null;
    if (last && f.t - last.t > 700) { this.seen = []; this.down = false; }
    this.seen.push(this.look(f));
    while (this.seen[0].t < f.t - 14_000) this.seen.shift();
    const s = this.seen, i = s.length - 1;
    if (i < 4) return null;
    const bend = this.smooth(i - 1), top = this.top(i);

    if (!this.down) {
      if (bend < top - 24) this.down = true;
      return null;
    }
    let low = i - 1;
    for (let k = i - 1; k > 0 && s[k].t > f.t - 12_000; k--) {
      if (this.smooth(k) < this.smooth(low)) low = k;
      if (this.smooth(k) > top - 5 && k < low) break;
    }
    const min = this.smooth(low), rise = bend - min;
    if (s[i].t - s[low].t > 9000) { this.down = false; return null; }
    // Over when the arms or legs are nearly straight again, or stopped getting straighter most of the way up.
    const slow = i > 7 && s[i].t - s[low].t > 250 && Math.abs(bend - this.smooth(i - 5)) < 3;
    if (rise < 20 || !(bend > top - 9 || (rise > (top - min) * 0.7 && slow))) return null;
    this.down = false;
    return this.finish(low, i - 1, top, min);
  }

  private look(f: PoseFrame): Look {
    const j = sideJoints('right'), shoulder = at(f, j.shoulder), hip = at(f, j.hip), ankle = at(f, j.ankle), push = this.exercise === 'pushup';
    const tall = shoulder[1] - hip[1], long = Math.hypot(shoulder[0] - hip[0], shoulder[2] - hip[2]);
    return {
      t: f.t, bend: push ? angle(f, j.shoulder, j.elbow, j.wrist) : angle(f, j.hip, j.knee, j.ankle), height: push ? shoulder[1] : hip[1],
      line: sag(shoulder, hip, ankle), level: push ? long > Math.abs(tall) * 0.9 : tall > long * 0.6, foot: push ? at(f, j.wrist) : ankle,
    };
  }

  /** The middle of three averages, so one wild frame changes nothing. */
  private smooth(i: number, key: 'bend' | 'line' | 'height' = 'bend'): number {
    const v = (k: number) => this.seen[Math.max(0, Math.min(this.seen.length - 1, k))][key];
    return (v(i - 1) + v(i) + v(i + 1) + [v(i - 1), v(i), v(i + 1)].sort((a, b) => a - b)[1] * 2) / 5;
  }

  /** How straight the arms or legs get for this person: near the most of the last seconds. */
  private top(i: number): number {
    const v: number[] = [];
    for (let k = i; k >= 0 && this.seen[k].t > this.seen[i].t - 14_000; k -= 2) v.push(this.seen[k].bend);
    return Math.max(145, Math.min(176, v.sort((a, b) => b - a)[Math.floor(v.length * 0.12)]));
  }

  private finish(low: number, end: number, top: number, min: number): Rep | null {
    const s = this.seen, bent = top - (top - min) * 0.05;
    let first = low, last = low;
    while (first > 0 && this.smooth(first) < bent) first--;
    while (last < end && this.smooth(last) < bent) last++;
    // Timed on the height of the body: an arm or a leg that is nearly straight bends a lot for a very small movement.
    const high = (i: number) => this.smooth(i, 'height'), under = (i: number, from: number) => high(i) < high(from) - (high(from) - high(low)) * EDGE;
    let from = low, to = low;
    while (from > first && under(from, first)) from--;
    while (to < last && under(to, last)) to++;
    const during = s.slice(from, to + 1), still = s[low].foot;
    const flat = during.filter((_, k) => this.smooth(from + k) < min + 3), bottom = (flat[0].t + flat[flat.length - 1].t) / 2;
    const down = (bottom - s[from].t) / (1 - EASE_IN), up = (s[to].t - bottom) / (1 - EASE_IN);
    const fell = high(first) - high(low);
    const moved = Math.max(...during.map((l) => Math.hypot(l.foot[0] - still[0], l.foot[1] - still[1])));
    const good = top - min > 24 && fell > (this.exercise === 'pushup' ? 0.04 : 0.05) && moved < 0.16 && down + up > 350
      && during.filter((l) => l.level).length > during.length * 0.8;
    if (!good) return null;

    const start = bottom - down, stop = bottom + up, felt = this.head.filter((h) => h.t >= start && h.t <= stop), both = felt.length >= 8;
    const line = this.exercise === 'pushup' ? Math.max(...during.map((_, k) => (this.smooth(from + k, 'line') + this.smooth(from + k + 1, 'line') + this.smooth(from + k - 1, 'line')) / 3)) : null;
    this.n++;
    return {
      n: this.n, start, bottom, end: stop, seenBy: both ? 'both' : 'camera',
      lowAngle: Math.round(min), lineOff: line === null ? null : Math.round(line), downMs: Math.round(down), upMs: Math.round(up),
      shake: both ? Math.round((felt.reduce((a, h) => a + h.side, 0) / felt.length) * 1000) / 1000 : null,
      headTilt: both ? Math.round(Math.max(...felt.map((h) => tiltBetween(felt[0], h)))) : null,
    };
  }
}
