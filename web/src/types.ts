/** One camera frame. Joints are 33 xyz triples in metres: x right, y up from the floor, z toward the camera. */
export interface PoseFrame {
  t: number;
  joints: number[];
  /** Height of the lowest part of the body above the floor, in metres, estimated from the camera. Standing or jumping, that is a foot. */
  footHeight: number;
  /** The same 33 points in the picture, as x, y, visibility. x runs right and y down, both in picture heights. Visibility goes from 0 to 1. */
  picture?: number[];
  /** Width divided by height for this picture. Older recordings used 16:9. */
  pictureAspect?: number;
}

/** One AirPod sample, already moved onto the page clock (milliseconds). */
export interface HandSample {
  t: number;
  /** How fast the hand is rotating, in degrees per second. */
  speed: number;
}

export type Side = 'left' | 'right';

export const J = {
  nose: 0, leftEar: 7, rightEar: 8,
  leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16,
  leftIndex: 19, rightIndex: 20, leftHip: 23, rightHip: 24, leftKnee: 25, rightKnee: 26,
  leftAnkle: 27, rightAnkle: 28, leftHeel: 29, rightHeel: 30, leftFoot: 31, rightFoot: 32,
} as const;

export function sideJoints(side: Side) {
  return side === 'right'
    ? { shoulder: J.rightShoulder, elbow: J.rightElbow, wrist: J.rightWrist, index: J.rightIndex, hip: J.rightHip, knee: J.rightKnee, ankle: J.rightAnkle }
    : { shoulder: J.leftShoulder, elbow: J.leftElbow, wrist: J.leftWrist, index: J.leftIndex, hip: J.leftHip, knee: J.leftKnee, ankle: J.leftAnkle };
}
