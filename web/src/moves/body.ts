import { J, sideJoints, type PoseFrame, type Side } from '../types';
import type { JointName, Move, Position } from './move';

type V3 = [number, number, number];
const at = (f: PoseFrame, i: number): V3 => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const middle = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const DEGREES = 180 / Math.PI;
/** Two joints closer than this, in metres, are a tracking mistake and not a limb. */
const TOO_SHORT = 0.03;

/** Length 1, or null when the tracker lost a joint. */
function unit(v: V3): V3 | null {
  const l = Math.hypot(...v);
  return Number.isFinite(l) && l > TOO_SHORT ? [v[0] / l, v[1] / l, v[2] / l] : null;
}

function angle(a: V3, corner: V3, b: V3): number | null {
  const u = unit(minus(a, corner)), v = unit(minus(b, corner));
  return u && v ? Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * DEGREES : null;
}

/** The angle of one joint in degrees. 180 is straight. For the shoulder, 0 is arm down. Null when it was not seen. */
export function jointAngle(f: PoseFrame, joint: JointName, side: Side): number | null {
  const s = sideJoints(side), p = (i: number) => at(f, i);
  if (joint === 'elbow') return angle(p(s.shoulder), p(s.elbow), p(s.wrist));
  if (joint === 'knee') return angle(p(s.hip), p(s.knee), p(s.ankle));
  if (joint === 'hip') return angle(p(s.shoulder), p(s.hip), p(s.knee));
  return angle(p(s.hip), p(s.shoulder), p(s.elbow));
}

/** How far the hips are off the straight line from shoulder to ankle, in degrees, seen from the player's side. */
export function lineOff(f: PoseFrame, side: Side): number | null {
  const s = sideJoints(side), across = unit(minus(at(f, J.leftShoulder), at(f, J.rightShoulder)));
  if (!across) return null;
  // Shoulders are wider than hips. Without this, a perfectly straight body would read about 9 degrees off.
  const flat = (i: number): V3 => { const p = at(f, i), d = p[0] * across[0] + p[1] * across[1] + p[2] * across[2]; return [p[0] - d * across[0], p[1] - d * across[1], p[2] - d * across[2]]; };
  const a = angle(flat(s.shoulder), flat(s.hip), flat(s.ankle));
  return a === null ? null : 180 - a;
}

/** How near a side of the body is to the camera, in metres. */
export function nearness(f: PoseFrame, side: Side): number {
  const s = sideJoints(side);
  return (f.joints[s.shoulder * 3 + 2] + f.joints[s.hip * 3 + 2]) / 2;
}

interface Posture {
  /** 1 is upright, 0 is lying flat, -1 is upside down. */
  upright: number;
  /** 1 is chest and face to the ceiling, -1 is to the floor. */
  faceUp: number;
  /** The same for the chest alone. */
  chestUp: number;
  chest: V3;
  trunk: V3;
}

function posture(f: PoseFrame): Posture | null {
  const ls = at(f, J.leftShoulder), rs = at(f, J.rightShoulder);
  const trunk = unit(minus(middle(ls, rs), middle(at(f, J.leftHip), at(f, J.rightHip)))), across = unit(minus(ls, rs));
  if (!trunk || !across) return null;
  const c = cross(across, trunk), l = Math.hypot(...c);
  if (l < 0.2) return null;
  const chest: V3 = [c[0] / l, c[1] / l, c[2] / l], face = unit(minus(at(f, J.nose), middle(at(f, J.leftEar), at(f, J.rightEar))));
  return { trunk, chest, upright: trunk[1], chestUp: chest[1], faceUp: face ? (chest[1] + face[1]) / 2 : chest[1] };
}

/** How far the body leans forward from upright, in degrees. Negative is backwards. */
export function forwardLean(f: PoseFrame): number | null {
  const p = posture(f);
  if (!p) return null;
  const flat = Math.hypot(p.chest[0], p.chest[2]);
  if (flat < 0.3) return null;
  return Math.atan2((p.trunk[0] * p.chest[0] + p.trunk[2] * p.chest[2]) / flat, p.trunk[1]) * DEGREES;
}

/**
 * On two feet, also deep in a crouch or bent so far forward that the back is level: the feet are under the hips, and hips and shoulders
 * are well above them. In a push-up the feet are far behind, lying on the back the shoulders are down, and on all fours the hands are.
 */
function onFeet(f: PoseFrame): boolean {
  const mid = (a: number, b: number) => middle(at(f, a), at(f, b)), hip = mid(J.leftHip, J.rightHip), foot = mid(J.leftAnkle, J.rightAnkle), shoulder = mid(J.leftShoulder, J.rightShoulder);
  const hands = Math.max(at(f, J.leftWrist)[1], at(f, J.rightWrist)[1]) - foot[1];
  return hip[1] - foot[1] > 0.25 && shoulder[1] - foot[1] > 0.35 && Math.hypot(hip[0] - foot[0], hip[2] - foot[2]) < 0.55 && !(hands < 0.15);
}

/** True when the body is in this position. Null when the tracker does not see enough to tell. */
export function inPosition(f: PoseFrame, position: Position): boolean | null {
  const p = posture(f);
  if (!p) return null;
  const upright = p.upright > 0.5, level = Math.abs(p.upright) < 0.65;
  if (position === 'standing') return upright || onFeet(f);
  if (position === 'sitting') {
    const hips = (['left', 'right'] as const).map((s) => jointAngle(f, 'hip', s)).filter((a) => a !== null);
    return hips.length ? upright && Math.min(...hips) < 135 : null;
  }
  if (position === 'hanging') {
    const above = Math.max(f.joints[J.leftWrist * 3 + 1] - f.joints[J.leftShoulder * 3 + 1], f.joints[J.rightWrist * 3 + 1] - f.joints[J.rightShoulder * 3 + 1]);
    return Number.isFinite(above) ? upright && above > 0.12 : null;
  }
  if (position === 'faceDown') return level && p.faceUp < -0.15;
  if (position === 'faceUp') return level && p.faceUp > 0.15;
  return level && Math.abs(p.chestUp) < 0.65;
}

const ASK: Record<Position, string> = {
  standing: 'Stand up straight.', sitting: 'Sit down with your back upright.', hanging: 'Hang from the bar.',
  faceDown: 'Get down, facing the floor.', faceUp: 'Lie on your back.', side: 'Lie on your side.',
};

/** What the player still has to do before this move can start, in plain words. Null when they are ready. */
export function notReady(f: PoseFrame, move: Move): string | null {
  const placed = inPosition(f, move.position), sides = ['left', 'right'] as const;
  if (placed === null || sides.every((s) => jointAngle(f, move.joint, s) === null)) return 'Step back until the camera sees your whole body.';
  // A set starts from standing straight, not from a crouch.
  const straight = move.position !== 'standing' || (posture(f)?.upright ?? 0) > 0.5;
  return placed && straight ? null : ASK[move.position];
}
