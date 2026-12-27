import type { AirSample } from '../src/head';
import { HeadReader } from '../src/head';
import type { Place } from '../src/contract';
import type { PoseFrame } from '../src/types';
import { SIDE_ON, type Athlete } from '../../mobile/src/flow/athlete';

/** Joints that are measured. The others get no noise, which keeps the study quick. */
const USED = [7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].flatMap((j) => [j * 3, j * 3 + 1, j * 3 + 2]);

/** Repeatable random numbers. */
export function dice(seed: number) {
  let s = (seed * 48271 + 11) % 2147483647;
  const next = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 5; i++) next();
  return { next, between: (a: number, b: number) => a + (b - a) * next(), normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) };
}
export type Dice = ReturnType<typeof dice>;

export interface Camera {
  fps: number; jitter: number; drop: number; toes?: boolean; blind?: [number, number][];
  /** Share of frames in which the whole body is upside down. Seen in real films of fast jumps. */
  flip?: number;
}

/**
 * What a tracker would report. `jitter` is how far each joint is off in metres (root mean square, all three directions
 * together). Half of the error is new in every frame, half drifts along for about a tenth of a second, as real trackers do.
 */
export function film(a: Athlete, from: number, to: number, c: Camera, d: Dice, jolt?: (t: number, f: PoseFrame) => void): { frames: PoseFrame[]; seen: number[][] } {
  const frames: PoseFrame[] = [], seen: number[][] = [], drift = new Array<number>(99).fill(0), sd = c.jitter / Math.sqrt(3) / Math.SQRT2;
  const keep = Math.exp(-1000 / c.fps / 100), shot = d.between(0, 1000 / c.fps);
  for (let n = 0, t = from + shot; t < to; n++, t = from + shot + (n * 1000) / c.fps) {
    for (const i of USED) drift[i] = drift[i] * keep + d.normal() * sd * Math.sqrt(1 - keep * keep);
    if (d.next() < c.drop || c.blind?.some(([x, y]) => t >= x && t < y)) continue;
    const f = a.body(t).frame;
    for (const i of USED) f.joints[i] += drift[i] + d.normal() * sd;
    jolt?.(t, f);
    if (c.flip && d.next() < c.flip) for (let k = 1; k < 99; k += 3) f.joints[k] = 2.05 - f.joints[k];
    frames.push(f);
    seen.push(c.toes ? [...SIDE_ON, 30, 32] : SIDE_ON);
  }
  return { frames, seen };
}

/** AirPod readings as they arrive: noise, a small constant error, lost packets, and Bluetooth bursts. */
export function listen(a: Athlete, from: number, to: number, place: Place, d: Dice, hz = 50, clock = 0): AirSample[] {
  const r = new HeadReader(), bias = [d.normal() * 0.012, d.normal() * 0.012, d.normal() * 0.012];
  for (let i = 0, t = from + d.between(0, 1000 / hz); t < to; i++, t += 1000 / hz) {
    if (d.next() < 0.02) continue;
    const p = a.packet(t, place), u = p.userAcceleration;
    u.x += bias[0] + d.normal() * 0.015; u.y += bias[1] + d.normal() * 0.015; u.z += bias[2] + d.normal() * 0.015;
    r.read(JSON.stringify(p), t + clock + (i % 4) * (1000 / hz));
  }
  return r.samples;
}

export const spread = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b), at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return { mean: v.reduce((a, b) => a + b, 0) / v.length, typical: middleAbs(v), p95: [...v.map(Math.abs)].sort((a, b) => a - b)[Math.floor(v.length * 0.95)], low: at(0.05), high: at(0.95) };
};
const middleAbs = (v: number[]) => [...v.map(Math.abs)].sort((a, b) => a - b)[Math.floor(v.length / 2)];
