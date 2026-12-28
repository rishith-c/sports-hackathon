import { J, sideJoints, type PoseFrame, type Side } from '../types';

export interface Tracking {
  seen: boolean;
  ready: boolean;
  guarding: boolean;
  hint: string;
}

const missing = (): Tracking => ({ seen: false, ready: false, guarding: false, hint: 'Show your face and shoulders.' });
const distance = (f: PoseFrame, a: number, b: number) => Math.hypot(...[0, 1, 2].map((k) => f.joints[a * 3 + k] - f.joints[b * 3 + k]));
export function visibleJoint(f: PoseFrame, i: number) {
  const p = f.picture, k = 3 * i;
  if ((f as PoseFrame & { guessed?: number[] }).guessed?.includes(i)) return false;
  return [0, 1, 2].every((n) => Number.isFinite(f.joints[k + n])) &&
    (!p || (p[k + 2] >= 0.5 && p[k] > 0 && p[k] < (f.pictureAspect ?? 16 / 9) && p[k + 1] > 0 && p[k + 1] < 1));
}

interface Arm { t: number; reach: number; way: number[] }
interface Swing { t: number; side: Side; speed: number }

/** HitCounter normally fits three points inside 110 ms. At lower frame rates
 * use the actual interval between three observed forearm directions instead.
 * Require both outward steps, starting at the face, so one bad frame cannot hit. */
function slowSwing(side: Side, arm: Arm[], width: number): Swing | null {
  if (arm.length < 3) return null;
  const [a, b, c] = arm, dt = c.t - a.t;
  if (dt < 110 || dt > 300 || a.reach > width * 1.15 || c.reach - a.reach < width * 0.38 ||
      Math.min(c.reach - b.reach, b.reach - a.reach) < width * 0.032) return null;
  const cosine = a.way.reduce((sum, v, i) => sum + v * c.way[i], 0);
  const speed = Math.acos(Math.max(-1, Math.min(1, cosine))) * 180_000 / (Math.PI * dt);
  return speed >= 300 ? { t: b.t, side, speed } : null;
}

/** Per player. The body is in metres, while the head's horizontal position
 * is in picture heights. Learn the scale of each separately. */
export class BoxingTracker {
  state = missing();
  private width = 0;
  private scale = 0;
  private middle: number | null = null;
  private last = -Infinity;
  private near = 0;
  private away = 0;
  private centred = 0;
  private lean = 0;
  private dodged = false;
  private arms: Record<Side, Arm[]> = { left: [], right: [] };
  private previous: Swing | null = null;

  reset() {
    this.state = missing();
    this.last = -Infinity;
    this.middle = this.previous = null;
    this.width = this.scale = this.near = this.away = this.centred = this.lean = 0;
    this.dodged = false;
    this.arms.left.length = this.arms.right.length = 0;
  }

  push(f: PoseFrame) {
    const { t, joints: j, picture: p } = f;
    const wide = distance(f, J.leftShoulder, J.rightShoulder);
    if (![J.nose, J.leftShoulder, J.rightShoulder].every((i) => visibleJoint(f, i)) || wide < 0.15 || wide > 0.8) {
      this.reset();
      return null;
    }
    const dt = Math.min(150, t - this.last);
    this.last = t;
    const smooth = 1 - Math.exp(-dt / 500);
    this.width = this.width ? this.width + (wide - this.width) * smooth : wide;
    const width = this.width;
    let near = true, arms = 0, swing: Swing | null = null, frame = f;
    for (const side of ['left', 'right'] as const) {
      const { wrist, elbow, shoulder } = sideJoints(side);
      const length = distance(f, wrist, elbow), reach = distance(f, wrist, J.nose), track = this.arms[side];
      const prev = track.at(-1);
      if (!visibleJoint(f, wrist) || !visibleJoint(f, elbow) || length < 0.1 || length > 0.55 ||
          (prev && Math.abs(prev.reach - reach) > width * (0.16 + (t - prev.t) * 0.016))) {
        // Mask an implausible hand for HitCounter too. The other arm may
        // still be visible and the original frame belongs to the renderer.
        if (frame === f) frame = { ...f, picture: p?.slice() ?? Array(99).fill(0.9) };
        frame.picture![wrist * 3 + 2] = 0;
        track.length = 0;
        near = false;
        continue;
      }
      arms++;
      near &&= reach <= width * (this.state.guarding ? 1.04 : 0.92);
      if (j[wrist * 3 + 1] < j[shoulder * 3 + 1] - width * 0.6) {
        track.length = 0;
        near = false;
        continue;
      }
      const way = [0, 1, 2].map((k) => (j[wrist * 3 + k] - j[elbow * 3 + k]) / length);
      track.push({ t, way, reach });
      if (track.length > 3) track.shift();
      const hit = slowSwing(side, track, width);
      if (hit && (!this.previous || hit.t - this.previous.t >= (side === this.previous.side ? 420 : 180))) swing = this.previous = hit;
    }
    this.near = near ? this.near + 1 : 0;
    this.away = near ? 0 : this.away + 1;
    this.centred = arms === 2 ? this.centred + 1 : 0;
    const guarding = this.near >= 3 || (this.state.guarding && this.away < 2);
    this.state = {
      seen: true, ready: this.centred >= 3, guarding,
      hint: arms < 2 ? 'Keep both hands and elbows in view.' : guarding ? 'Guard up. Punch to strike.' : 'Hands by your face to guard. Lean to dodge.',
    };

    let dodge = 0;
    if (p) {
      const x = p[J.nose * 3], neck = Math.abs(p[J.nose * 3 + 1] - (p[J.leftShoulder * 3 + 1] + p[J.rightShoulder * 3 + 1]) / 2);
      const ruler = Math.max(0.05, 1.4 * neck, Math.abs(p[J.leftShoulder * 3] - p[J.rightShoulder * 3]));
      this.scale = this.scale ? this.scale + (ruler - this.scale) * smooth : ruler;
      this.middle ??= x;
      const offset = (x - this.middle) / this.scale;
      const direction = Math.abs(offset) > 0.42 ? Math.sign(offset) : 0;
      if (direction && direction === this.lean && !this.dodged) { dodge = -direction; this.dodged = true; }
      this.lean = direction;
      if (Math.abs(offset) < 0.19) this.dodged = false;
      // Follow a gradual change of position. A slip lasts only a moment.
      this.middle += (x - this.middle) * (1 - Math.exp(-dt / (direction ? 1500 : 640)));
    }
    return { dodge, swing, arms, frame };
  }
}
