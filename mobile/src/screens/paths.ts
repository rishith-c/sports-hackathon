import type { JumpClip } from '../../../web/src/contract';
import { J } from '../../../web/src/types';

/** Lines drawn from what was really tracked: where the hips went during a jump. No React here. */

export interface Point { t: number; x: number; y: number }

/** The middle of the hips in every tracked frame, in metres. */
export function hips(clip: JumpClip): Point[] {
  return clip.frames.map(({ t, joints }) => ({
    t,
    x: (joints[J.leftHip * 3]! + joints[J.rightHip * 3]!) / 2,
    y: (joints[J.leftHip * 3 + 1]! + joints[J.rightHip * 3 + 1]!) / 2,
  })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** One jump from take-off to landing, starting at 0, 0. Along: metres forward for a broad jump, seconds for a high jump. */
export interface Hop { n: number; along: number; up: number; points: { x: number; y: number }[] }

export function hop(clip: JumpClip): Hop | null {
  const air = hips(clip).filter((p) => p.t >= clip.takeoff && p.t <= clip.land);
  if (air.length < 4) return null;
  const a = air[0]!;
  const z = air[air.length - 1]!;
  const way = Math.sign(z.x - a.x) || 1;
  const broad = clip.exercise === 'broadjump';
  const points = air.map((p) => ({ x: broad ? (p.x - a.x) * way : (p.t - a.t) / 1000, y: p.y - a.y }));
  return { n: clip.rep.n, along: Math.max(...points.map((p) => p.x)), up: Math.max(...points.map((p) => p.y)), points };
}

const n = (v: number) => v.toFixed(1);

/** A smooth SVG line through points (Catmull-Rom as Bézier curves). It passes through every point it is given. */
export function smooth(p: { x: number; y: number }[]): string {
  if (p.length < 2) return '';
  let d = `M${n(p[0]!.x)} ${n(p[0]!.y)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i]!, b = p[i]!, c = p[i + 1]!, e = p[i + 2] ?? c;
    d += `C${n(b.x + (c.x - a.x) / 6)} ${n(b.y + (c.y - a.y) / 6)} ${n(c.x - (e.x - b.x) / 6)} ${n(c.y - (e.y - b.y) / 6)} ${n(c.x)} ${n(c.y)}`;
  }
  return d;
}

/** Hip height at a moment of the clip, between the two nearest frames. */
export function heightAt(path: Point[], t: number): number {
  const i = path.findIndex((p) => p.t >= t);
  if (i <= 0) return (i === 0 ? path[0] : path[path.length - 1])?.y ?? 0;
  const a = path[i - 1]!, b = path[i]!;
  return a.y + ((b.y - a.y) * (t - a.t)) / (b.t - a.t || 1);
}
