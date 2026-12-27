import type { Rep } from '../contract';
import { J, type PoseFrame } from '../types';
import { MoveCounter } from './counter';
import { FrontPushup, look, onArms, seen } from './front-pushup';
import type { Move } from './move';

/** What the player reads when a push-up cannot be seen. Each says what is missing, and none of them asks for feet. */
export const NO_ARMS = "Close the screen a little, I can't see your arms.", NO_TOP = 'Tilt the screen back a little.', NO_PLAYER = 'Move into view, so I can see your head, shoulders and arms.', GET_DOWN = 'Get on your hands, arms straight.';

/** A movement on the hands, chest to the floor, that bends the elbows. The exercise of a lesson does not say it: a plank is filed there too. */
export const isPushup = (m: Move | null | undefined): m is Move => !!m && m.kind === 'reps' && m.joint === 'elbow' && m.position === 'faceDown';

const any = (f: PoseFrame, ...joints: number[]) => joints.some((i) => seen(f, i));

/** How far apart the shoulders are, in picture heights. From the side they are nearly one. */
const shoulders = ({ picture: p }: PoseFrame) => Math.hypot(p![J.leftShoulder * 3] - p![J.rightShoulder * 3], p![J.leftShoulder * 3 + 1] - p![J.rightShoulder * 3 + 1]);

/** Length of the trunk against the shoulders in the picture: about 1 from the front, 3 and more from the side. */
function long(f: PoseFrame): number {
  if (shoulders(f) < 0.06) return 6;
  const p = f.picture!, x = (a: number, b: number) => (p[a * 3] + p[b * 3]) / 2, y = (a: number, b: number) => (p[a * 3 + 1] + p[b * 3 + 1]) / 2, { leftShoulder: L, rightShoulder: R, leftHip, rightHip } = J;
  return Math.hypot(x(L, R) - x(leftHip, rightHip), y(L, R) - y(leftHip, rightHip)) / shoulders(f);
}

/** Facing the camera, so nothing below the arms can be seen. */
export const frontOn = (f: PoseFrame) => !!f.picture && long(f) < 1.9;

/** What a push-up needs to be seen: a shoulder and an arm. The feet may be anywhere. */
export const pushupSeen = (f: PoseFrame) => !f.picture || (any(f, J.leftShoulder, J.rightShoulder) && any(f, J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist));

/** What is missing, in words, or null. */
export function pushupMissing(f: PoseFrame): string | null {
  if (pushupSeen(f)) return null;
  const high = Math.min(f.picture![J.leftShoulder * 3 + 1], f.picture![J.rightShoulder * 3 + 1]) < 0;
  return high ? NO_TOP : any(f, J.leftShoulder, J.rightShoulder, J.nose) ? NO_ARMS : NO_PLAYER;
}

/** From the front: on the hands with straight arms, where a set begins. */
export function onHands(f: PoseFrame): boolean {
  const l = look(f);
  return !!l && onArms(l);
}

/** Counts push-ups from the front and from the side and picks the view by itself. Every real repetition comes out once, with its flaw. */
export class PushupCounter {
  private readonly side: MoveCounter;
  private readonly front = new FrontPushup();
  private long: number | null = null;
  private facing = false;
  private n = 0;
  private last = -Infinity;
  private legs: { t: number; seen: boolean }[] = [];
  readonly held = 0;

  constructor(move: Move) { this.side = new MoveCounter(move, true); }

  /** In front of the camera, and it knows how this player looks on straight arms. */
  get ready() { return this.facing && this.front.ready; }

  /** In the middle of a repetition in front of the camera. A body that is gone for a moment is then under the picture. */
  get under() { return this.facing && this.front.under; }

  push(f: PoseFrame): Rep | null {
    if (f.picture) {
      this.long = this.long === null ? long(f) : this.long + (Math.min(6, long(f)) - this.long) * 0.15;
      this.facing = this.long < (this.facing ? 2.2 : 1.7);
    } else this.facing = false;
    this.legs.push({ t: f.t, seen: !f.picture || any(f, J.leftAnkle, J.rightAnkle) });
    while (this.legs[0].t < f.t - 15_000) this.legs.shift();
    const front = this.front.push(f), side = this.side.push(f), rep = this.facing ? front : side;
    // The view can change in the middle of a repetition.
    if (!rep || rep.bottom <= this.last) return null;
    this.last = rep.end;
    const during = this.legs.filter((l) => l.t >= rep.start && l.t <= rep.end), legs = during.filter((l) => l.seen).length * 2 >= during.length;
    // Without the feet the line of the body is a guess.
    // A dip below the camera is still an attempt, but its unseen depth
    // cannot by itself pass a lesson.
    const hidden = rep === front && front.front.depth === null;
    return { ...rep, n: ++this.n, lineOff: legs ? rep.lineOff : null, flaw: hidden && rep.flaw === null ? undefined : rep.flaw };
  }
}
