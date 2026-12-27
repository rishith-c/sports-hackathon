import type { Exercise } from './contract';
import { legSeen, wholeSeen } from './jump';
import { J, type PoseFrame } from './types';

/** How long the legs have to be there before they are followed, and how long they may be gone. */
const COME = 250, GO = 180;
/** These need no legs: with the arms alone the athlete stands and the arms are the player's. */
const ARMS: readonly Exercise[] = ['punch', 'dink'];

/**
 * What the athlete on the stage copies. The tracker always gives a whole body, also of someone who sits at the desk, and then the legs
 * are made up. So the whole body is copied only while the legs are really in the picture. For boxing and pickleball the head and the arms
 * are, on a body that stands. Otherwise null: he stands there by himself.
 */
export class Mirror {
  private since: number | null = null;
  private last = -Infinity;
  private whole = false;

  constructor(private readonly standing: () => ArrayLike<number>) {}

  copy(f: PoseFrame, now: number, exercise: Exercise | null): PoseFrame | null {
    // On the floor the body fills the width of the picture and not its height.
    const seen = exercise === 'pushup' ? legSeen(f) : wholeSeen(f);
    if (seen) { this.last = now; this.since ??= now; if (now - this.since >= COME) this.whole = true; }
    else { this.since = null; if (now - this.last > GO) this.whole = false; }
    if (this.whole) return f;
    return exercise && ARMS.includes(exercise) ? onStandingLegs(f, this.standing()) : null;
  }
}

/** The head and arms of the player on a body that stands: the shoulders of the one on the shoulders of the other. */
export function onStandingLegs(f: PoseFrame, stand: ArrayLike<number>): PoseFrame {
  const joints = Array.from(stand), mid = (j: ArrayLike<number>, k: number) => (j[J.leftShoulder * 3 + k] + j[J.rightShoulder * 3 + k]) / 2;
  const by = [0, 1, 2].map((k) => mid(stand, k) - mid(f.joints, k));
  // Everything before the hips is the head, the shoulders, the arms and the hands.
  for (let i = 0; i < J.leftHip * 3; i++) joints[i] = f.joints[i] + by[i % 3];
  return { ...f, joints: joints as PoseFrame['joints'], footHeight: 0 };
}
