import { J, sideJoints, type PoseFrame } from '../types';
import { isJump, type Exercise } from '../contract';

/** Made-up movement for the preview only. It is not a person, and nothing is measured from it. */

const REP = 2600;
type Point = [number, number];

/** The joint between two bones, on the side given by `turn`. */
function bend([ax, ay]: Point, [bx, by]: Point, upper: number, lower: number, turn: 1 | -1): Point {
  const d = Math.hypot(bx - ax, by - ay) || 1e-6, reach = Math.min(d, (upper + lower) * 0.999);
  const along = (upper ** 2 - lower ** 2 + reach ** 2) / (2 * reach), out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2)) * turn;
  const ux = (bx - ax) / d, uy = (by - ay) / d;
  return [ax + ux * along - uy * out, ay + uy * along + ux * out];
}

/** One repetition every 2.6 seconds. The player faces right, side on to the camera. */
export function sampleMove(exercise: Exercise, t: number): PoseFrame {
  const down = (1 - Math.cos((t / REP) * 2 * Math.PI)) / 2;
  const joints = new Array<number>(99).fill(0);
  const put = (i: number, [x, y]: Point, z: number) => { joints[i * 3] = x; joints[i * 3 + 1] = y; joints[i * 3 + 2] = z; };
  const jump = isJump(exercise) ? jumpPose(t % REP, exercise === 'broadjump') : null;
  const body = jump?.pose ?? (exercise === 'pushup' ? pushup(down) : squat(down));
  for (const [side, z] of [['right', 1], ['left', -1]] as const) {
    const j = sideJoints(side), right = side === 'right';
    put(j.shoulder, body.shoulder, z * 0.19); put(j.elbow, body.elbow, z * 0.24); put(j.wrist, body.wrist, z * 0.22); put(j.index, body.index, z * 0.22);
    put(j.hip, body.hip, z * 0.11); put(j.knee, body.knee, z * 0.13); put(j.ankle, body.ankle, z * 0.12);
    put(right ? J.rightHeel : J.leftHeel, body.heel, z * 0.12); put(right ? J.rightFoot : J.leftFoot, body.toe, z * 0.14);
    put(right ? J.rightEar : J.leftEar, body.ear, z * 0.07);
  }
  put(J.nose, body.nose, 0);
  return { t, joints, footHeight: jump?.rise ?? 0 };
}

/** Dip, drive, ballistic flight, then bend the knees on landing. Side view, metres. */
function jumpPose(t: number, broad: boolean) {
  const ease = (from: number, to: number) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, (t - from) / (to - from))))) / 2;
  const dip = ease(120, 620), drive = ease(620, 880), catchJump = ease(1390, 1630), stand = ease(1630, 2180);
  const flight = Math.max(0, Math.min(1, (t - 880) / 557));
  const rise = 4.905 * .557 ** 2 * flight * (1 - flight);
  const pose = squat(.78 * (dip - drive) + .68 * (catchJump - stand) + (broad ? .22 : .1) * Math.sin(Math.PI * flight));
  const swing = -85 - 58 * dip + (broad ? 170 : 210) * drive - (broad ? 28 : 68) * catchJump - 84 * stand;
  const reach = (length: number): Point => [pose.shoulder[0] + length * Math.cos(swing * Math.PI / 180),
    pose.shoulder[1] + length * Math.sin(swing * Math.PI / 180)];
  pose.elbow = reach(.29); pose.wrist = reach(.55); pose.index = reach(.65);
  for (const point of Object.values(pose)) {
    if (broad) point[0] += (flight - .5) * 1.28;
    point[1] += rise;
  }
  return { pose, rise };
}

function pushup(down: number) {
  const ankle: Point = [-0.72, 0.11], shoulder: Point = [0.62, 0.6 - 0.34 * down], wrist: Point = [0.6, 0.04];
  const line = (u: number): Point => [ankle[0] + (shoulder[0] - ankle[0]) * u, ankle[1] + (shoulder[1] - ankle[1]) * u];
  return {
    shoulder, wrist, ankle, elbow: bend(shoulder, wrist, 0.29, 0.28, -1), index: [0.7, 0.03] as Point, hip: line(0.62), knee: line(0.31),
    heel: [-0.78, 0.13] as Point, toe: [-0.68, 0.02] as Point, ear: [shoulder[0] + 0.21, shoulder[1] + 0.05] as Point, nose: [shoulder[0] + 0.27, shoulder[1] - 0.03] as Point,
  };
}

function squat(down: number) {
  const ankle: Point = [0, 0.09], hip: Point = [-0.02 - 0.3 * down, 0.92 - 0.44 * down], lean = 0.06 + 0.62 * down;
  const shoulder: Point = [hip[0] + 0.5 * Math.sin(lean), hip[1] + 0.5 * Math.cos(lean)];
  // Straight arms, hanging at the top and reaching forward at the bottom.
  const arm = ((-80 + 76 * down) * Math.PI) / 180, along = (r: number): Point => [shoulder[0] + r * Math.cos(arm), shoulder[1] + r * Math.sin(arm)];
  return {
    shoulder, elbow: along(0.29), wrist: along(0.55), index: along(0.65), hip, ankle,
    knee: bend(hip, ankle, 0.43, 0.42, 1), heel: [-0.05, 0.04] as Point, toe: [0.16, 0.03] as Point,
    ear: [shoulder[0] + 0.03 + 0.05 * down, shoulder[1] + 0.24] as Point, nose: [shoulder[0] + 0.13 + 0.05 * down, shoulder[1] + 0.22] as Point,
  };
}
