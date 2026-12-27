import type { Exercise } from '../../../web/src/contract';
import { sideJoints, type PoseFrame, type Side } from '../../../web/src/types';
import type { BodyEvent } from '../link';

/** What the camera says about where the player is, before a jump or a set. */
export type Todo = 'step-in' | 'show-feet' | 'stand-still' | 'get-into-position';

/** The side the camera really sees in this frame. */
export function nearSide(seen: number[]): Side {
  const count = (s: Side) => { const j = sideJoints(s); return [j.shoulder, j.elbow, j.wrist, j.hip, j.knee, j.ankle].filter((i) => seen.includes(i)).length; };
  return count('left') > count('right') ? 'left' : 'right';
}

export const at = (f: PoseFrame, i: number) => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]] as const;

/** Angle at the middle joint, in degrees. 180 is straight. */
export function angle(f: PoseFrame, a: number, mid: number, b: number): number {
  const m = at(f, mid), u = at(f, a).map((v, i) => v - m[i]), v = at(f, b).map((x, i) => x - m[i]);
  const size = Math.hypot(...u) * Math.hypot(...v);
  return size < 1e-9 ? 180 : (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / size))) * 180) / Math.PI;
}

/** True in the start position: standing straight for squats and jumps, arms straight and body level for push-ups. */
export function inPosition(e: BodyEvent, exercise: Exercise): boolean {
  const s = sideJoints(nearSide(e.seen)), f = e.frame;
  const shoulder = at(f, s.shoulder), hip = at(f, s.hip), ankle = at(f, s.ankle), wrist = at(f, s.wrist);
  if (exercise === 'pushup') {
    const lean = Math.abs(shoulder[1] - ankle[1]) / Math.max(0.1, Math.hypot(shoulder[0] - ankle[0], shoulder[2] - ankle[2]));
    return lean < 0.75 && shoulder[1] - wrist[1] > 0.25 && angle(f, s.shoulder, s.elbow, s.wrist) > 145;
  }
  const back = Math.hypot(shoulder[0] - hip[0], shoulder[2] - hip[2]) / Math.max(0.05, shoulder[1] - hip[1]);
  return shoulder[1] > hip[1] && back < 0.5 && angle(f, s.hip, s.knee, s.ankle) > 150;
}

export const visible = (e: BodyEvent) => e.confidence >= 0.3 && e.seen.length > 0;

/** Watches the start position. `todo` is null when everything is right and the player is still. */
export class Ready {
  private hips: { t: number; at: readonly [number, number, number] }[] = [];

  look(e: BodyEvent, exercise: Exercise): Todo | null {
    if (!visible(e)) { this.hips = []; return 'step-in'; }
    const s = sideJoints(nearSide(e.seen)), t = e.frame.t;
    if (!e.seen.includes(s.hip) && !e.seen.includes(s.shoulder)) return 'step-in';
    if (!e.seen.includes(s.ankle)) return 'show-feet';
    this.hips.push({ t, at: at(e.frame, s.hip) });
    while (this.hips[0].t < t - 600) this.hips.shift();
    if (!inPosition(e, exercise)) return 'get-into-position';
    // Averages of both halves, so a trembling tracker is not mistaken for a moving player.
    const half = (from: number, to: number) => { const h = this.hips.filter((p) => p.t >= from && p.t <= to); return [0, 1, 2].map((c) => h.reduce((a, p) => a + p.at[c], 0) / Math.max(1, h.length)); };
    if (this.hips.length < 4) return 'stand-still';
    const a = half(t - 600, t - 300), b = half(t - 300, t);
    return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.04 ? 'stand-still' : null;
  }

  reset() { this.hips = []; }
}

/** The far arm and leg are only guessed when the player stands side on, so whatever counts gets the seen side twice. */
export function mirrored(e: BodyEvent): PoseFrame {
  const near = nearSide(e.seen), a = sideJoints(near), b = sideJoints(near === 'left' ? 'right' : 'left');
  const j = [...e.frame.joints];
  for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] as const) {
    if (e.seen.includes(b[k])) continue;
    for (let c = 0; c < 3; c++) j[b[k] * 3 + c] = j[a[k] * 3 + c];
  }
  return { ...e.frame, joints: j };
}
