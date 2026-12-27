import type { HeadSample, Rep } from '../contract';
import { inPosition, notReady, MOVES, type Move } from '../moves';
import { jointAngle } from '../moves/body';
import type { PoseFrame } from '../types';

export const NO_BODY = 'Move into view so the camera can see your whole body.';
export const TOO_CLOSE = 'Step back so your whole body fits in the picture.';
export const MIN_CONFIDENCE = .5;

export interface Framing {
  /** Supplied by the image tracker. World joints alone have no image boundaries. */
  tooClose?: boolean;
  confidence?: number;
}

export function issue(frame: PoseFrame | null, move: Move | null, ready: boolean, framing: Framing) {
  if (framing.tooClose) return TOO_CLOSE;
  if (!frame || frame.joints.length < 99 || (framing.confidence !== undefined && !(framing.confidence >= MIN_CONFIDENCE))) return NO_BODY;
  // A jump starts standing, with a visible knee, just like a squat.
  const movement = move ?? MOVES.squat;
  if (inPosition(frame, movement.position) === null) return NO_BODY;
  if (jointAngle(frame, movement.joint, 'left') === null && jointAngle(frame, movement.joint, 'right') === null) return TOO_CLOSE;
  // During a real rep a person can leave the starting position (e.g. a sit-up).
  return ready ? notReady(frame, movement) : null;
}

/** Only samples covering the rep can add measurements. Gaps are not stillness. */
export class HeadReadings {
  private samples: HeadSample[] = [];

  push(s: HeadSample) {
    if (![s.t, s.side, s.pitch, s.roll].every(Number.isFinite) || s.t <= (this.samples.at(-1)?.t ?? -Infinity)) return;
    this.samples.push({ ...s });
    while (this.samples[0].t < s.t - 20_000) this.samples.shift();
  }

  addTo(rep: Rep): Rep {
    const samples = this.samples.filter(s => s.t >= rep.start && s.t <= rep.end);
    const first = samples[0], last = samples.at(-1);
    if (!last || samples.length < 2 || first.t - rep.start > 250 || rep.end - last.t > 250
        || samples.some((s, i) => i > 0 && s.t - samples[i - 1].t > 250)) return rep;
    const delta = (angle: number) => (angle + 540) % 360 - 180;
    let shake = 0, headTilt = 0;
    for (const s of samples) {
      shake += Math.abs(s.side);
      headTilt = Math.max(headTilt, Math.hypot(delta(s.pitch - first.pitch), delta(s.roll - first.roll)));
    }
    return { ...rep, shake: shake / samples.length, headTilt, seenBy: 'both' };
  }
}
