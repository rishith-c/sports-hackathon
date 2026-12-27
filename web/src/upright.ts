import { J, type PoseFrame } from './types';

/**
 * The tracker's depth leans everybody towards the camera: people who stood upright came out 16 to 18 degrees off, filmed from
 * the side and from the front. This takes that lean out for the athlete on the screen. Only the depth changes, so everything
 * still agrees with the picture. Jumps are measured in jump.ts, from the frames as they came.
 */
export class Upright {
  /** Metres towards the camera for each metre up. The start is what the two films gave. */
  private lean = 0.3;

  /** Learns the lean from a player who stands: slowly, so that a bow or a dip does not count. */
  see(f: PoseFrame) {
    const at = (a: number, b: number, k: number) => (f.joints[a * 3 + k] + f.joints[b * 3 + k]) / 2;
    const foot = (k: number) => at(J.leftAnkle, J.rightAnkle, k), knee = (k: number) => at(J.leftKnee, J.rightKnee, k), hip = (k: number) => at(J.leftHip, J.rightHip, k), top = (k: number) => at(J.leftShoulder, J.rightShoulder, k);
    const up = top(1) - foot(1), off = (k: (c: number) => number, from: (c: number) => number) => Math.abs(k(0) - from(0)) / Math.max(0.05, k(1) - from(1));
    // Upright in the picture, from the feet to the shoulders, with nothing bent and the feet on the floor.
    if (f.footHeight > 0 || up < 1 || off(top, foot) > 0.06 || off(knee, foot) > 0.12 || off(hip, knee) > 0.12) return;
    const now = (top(2) - foot(2)) / up;
    if (Math.abs(now) < 0.6) this.lean += (now - this.lean) * 0.02;
  }

  /** The same frame, with the player standing as straight as he did. */
  fix = (f: PoseFrame): PoseFrame => {
    const joints = f.joints.slice();
    for (let i = 2; i < joints.length; i += 3) joints[i] -= (joints[i - 1] - f.footHeight) * this.lean;
    return { ...f, joints };
  };
}
