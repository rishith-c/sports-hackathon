import * as THREE from 'three';

/** How far real joints go. The recorded motions (blender/joints.ts) and the body that follows the camera (person.ts) both stop here. */

const RAD = Math.PI / 180, still = new THREE.Quaternion(), euler = new THREE.Euler();

/** In degrees from standing, about x (forward and back), y (left and right) and z (sideways). For the left side: the right side is its mirror image. */
const REACH = {
  Foot: [[-30, 52], [-22, 22], [-24, 24]], // Toes up 30, toes down 52.
  Hand: [[-88, 88], [-35, 35], [-88, 88]],
  Neck: [[-28, 26], [-38, 38], [-22, 22]],
  Head: [[-26, 24], [-38, 38], [-20, 20]],
} as const;

/** Stops softly: the last fifth of the way gets harder and harder, and it never goes past the end. */
export function stop(v: number, lo: number, hi: number): number {
  const end = v < 0 ? lo : hi, free = end * 0.8, room = end - free;
  if (Math.abs(v) <= Math.abs(free)) return v;
  return free + room * (1 - Math.exp(-(v - free) / room));
}

/** Brings the turn of a foot, hand, neck or head, as seen from the bone above it, back to where a real one can go. Changes `q`. */
export function within(q: THREE.Quaternion, joint: keyof typeof REACH, right = false): THREE.Quaternion {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  // A joint that is turned right round has no nearest stop. Come back most of the way first.
  if (angle > 1.4) q.slerp(still, 1 - 1.4 / angle);
  const [x, y, z] = REACH[joint], m = right ? -1 : 1;
  euler.setFromQuaternion(q, 'XYZ');
  euler.set(stop(euler.x, x[0] * RAD, x[1] * RAD), m * stop(m * euler.y, y[0] * RAD, y[1] * RAD), m * stop(m * euler.z, z[0] * RAD, z[1] * RAD), 'XYZ');
  return q.setFromEuler(euler);
}
