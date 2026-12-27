import * as THREE from 'three';
import { stop, within } from '../src/joints';

/**
 * Makes every joint move like a real one. A recording is made of markers on skin, so in it a knee can bend sideways and a foot can turn right round.
 * Elbows and knees are hinges, the other joints stop where a trained athlete's stop, and no joint turns faster than muscles can turn it.
 */

type Quat = THREE.Quaternion;
type Vec = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const RAD = Math.PI / 180, { clamp, smoothstep } = THREE.MathUtils;

/** How far a shin and a forearm turn about their own length, in degrees. */
const ROLL = { Leg: 12, ForeArm: 80 };
/** The fastest turn of each joint, in degrees a second. A thrower's arm is the fastest thing on a body. */
const FASTEST: [RegExp, number][] = [[/ForeArm$/, 2100], [/Arm$/, 1700], [/Hand$/, 1500], [/UpLeg$/, 1150], [/Leg$/, 1400], [/Foot$/, 1000], [/ToeBase$/, 900], [/Hips/, 850], [/./, 600]];

function bell(wide: number) {
  const n = Math.ceil(wide * 2.5), k = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-(((i - n) / wide) ** 2) / 2)), sum = k.reduce((a, b) => a + b);
  return { n, k: k.map((v) => v / sum) };
}
/** A weighted average over the frames around each one. */
export function calm(list: number[], wide: number): number[] {
  const { n, k } = bell(wide), last = list.length - 1;
  return list.map((_, i) => k.reduce((s, w, j) => s + w * list[clamp(i + j - n, 0, last)], 0));
}
export function calmTurns(list: Quat[], wide: number): Quat[] {
  const { n, k } = bell(wide), last = list.length - 1;
  return list.map((mid, i) => {
    const s = [0, 0, 0, 0];
    k.forEach((w, j) => { const q = list[clamp(i + j - n, 0, last)], v = q.dot(mid) < 0 ? -w : w; s[0] += q.x * v; s[1] += q.y * v; s[2] += q.z * v; s[3] += q.w * v; });
    return Q().set(s[0], s[1], s[2], s[3]).normalize();
  });
}

/** The part of a turn that goes about this line, in radians. */
const about = (q: Quat, line: Vec) => { const a = 2 * Math.atan2(q.x * line.x + q.y * line.y + q.z * line.z, q.w); return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };

interface Hinge { upper: number; lower: number; end: number; ends: number[]; knee: boolean; u: Vec; f: Vec; axis: Vec; long: [number, number]; roll: number }

export class Joints {
  private hinges: Hinge[] = [];
  private stops: { bone: number; parent: number; tail: number[]; joint: 'Foot' | 'Hand' | 'Neck' | 'Head'; right: boolean }[] = [];

  /** `at` is where a bone is when the body stands at rest, and `parents` the bone before each one, -1 for the first. */
  constructor(private bones: string[], private parents: number[], at: (bone: string) => Vec, private fps: number) {
    const index = (name: string) => bones.indexOf(name);
    for (const S of ['Left', 'Right']) {
      for (const [a, b, c, ends] of [['UpLeg', 'Leg', 'Foot', ['Foot', 'ToeBase']], ['Arm', 'ForeArm', 'Hand', ['Hand']]] as const) {
        const u = at(S + b).clone().sub(at(S + a)), f = at(S + c).clone().sub(at(S + b)), knee = a === 'UpLeg', long: [number, number] = [u.length(), f.length()];
        u.normalize(); f.normalize();
        // A knee bends about the line from left to right. An elbow bends the way it is already a little bent at rest.
        const axis = knee ? V(1).addScaledVector(u, -u.x).normalize() : V().crossVectors(u, f).normalize();
        this.hinges.push({ upper: index(S + a), lower: index(S + b), end: index(S + c), ends: ends.map((e) => index(S + e)), knee, u, f, axis, long, roll: ROLL[knee ? 'Leg' : 'ForeArm'] * RAD });
      }
      for (const [bone, tail] of [['Foot', ['ToeBase']], ['Hand', []]] as ['Foot' | 'Hand', string[]][]) this.stops.push({ bone: index(S + bone), parent: parents[index(S + bone)], tail: tail.map((t) => index(S + t)), joint: bone, right: S === 'Right' });
    }
    for (const [bone, tail] of [['Neck', ['Head']], ['Head', []]] as ['Neck' | 'Head', string[]][]) this.stops.push({ bone: index(bone), parent: parents[index(bone)], tail: tail.map(index), joint: bone, right: false });
  }

  /** Slows down every joint that turns faster than a real one, and only around that moment. `turns` is how far each bone has turned from rest, for every frame. */
  slow(turns: Quat[][]) {
    const local = this.bones.map((_, n) => { const p = this.parents[n]; return turns.map((f) => (p < 0 ? f[n].clone() : f[p].clone().invert().multiply(f[n]))); });
    this.bones.forEach((name, n) => {
      local[n] = this.steady(local[n], name);
    });
    turns.forEach((f, i) => f.forEach((q, n) => { const p = this.parents[n]; if (p < 0) q.copy(local[n][i]); else q.multiplyQuaternions(f[p], local[n][i]); }));
  }

  /** The same for one joint only, after something else has moved it. */
  slowOne(turns: Quat[][], name: string) {
    const n = this.bones.indexOf(name), p = this.parents[n];
    this.steady(turns.map((f) => f[p].clone().invert().multiply(f[n])), name).forEach((q, i) => turns[i][n].multiplyQuaternions(turns[i][p], q));
  }

  /** The same turns, smoother wherever this joint is faster than a real one. */
  private steady(list: Quat[], name: string): Quat[] {
    const most = (FASTEST.find(([k]) => k.test(name))![1] * RAD) / this.fps;
    for (const wide of [1.2, 1.8, 2.5, 3.5, 5, 7, 9]) {
      const over = list.map((q, i) => (i && q.angleTo(list[i - 1]) > most ? 1 : 0)), n = Math.ceil(wide * 2);
      if (!over.includes(1)) break;
      const near = calm(over.map((_, i) => Math.max(...over.slice(Math.max(0, i - n), i + n + 1))), wide), soft = calmTurns(list, wide);
      list = list.map((q, i) => q.clone().slerp(soft[i], near[i]));
    }
    // A joint that turns half round between two frames has no middle to go through. It follows at its fastest until it has caught up.
    for (let i = 1; i < list.length; i++) if (list[i].angleTo(list[i - 1]) > most) list[i] = list[i - 1].clone().rotateTowards(list[i], most);
    return list;
  }

  /** Lets every joint bend only the way it can. Hands and feet stay where they are. */
  bound(turns: Quat[][]) {
    for (const h of this.hinges) {
      const by = turns.map((f) => this.hinge(h, f));
      // The upper arm or thigh turns about its own length, until the elbow or knee points the way it bends.
      calm(by, 1.5).forEach((angle, i) => {
        const f = turns[i], upper = f[h.upper], lower = f[h.lower], line = h.u.clone().applyQuaternion(upper);
        upper.premultiply(Q().setFromAxisAngle(line, angle));
        const now = upper.clone().invert().multiply(lower), to = h.f.clone().applyQuaternion(now), swing = Q().setFromUnitVectors(h.f, to);
        const roll = about(swing.clone().invert().multiply(now), h.f);
        lower.copy(upper).multiply(swing).multiply(Q().setFromAxisAngle(h.f, stop(roll, -h.roll, h.roll)));
      });
    }
    for (const s of this.stops) {
      const now = this.steady(turns.map((f) => within(f[s.parent].clone().invert().multiply(f[s.bone]), s.joint, s.right)), this.bones[s.bone]);
      turns.forEach((f, i) => {
        const was = f[s.bone].clone().invert(), tail = s.tail.map((t) => was.clone().multiply(f[t]));
        f[s.bone].multiplyQuaternions(f[s.parent], now[i]);
        s.tail.forEach((t, k) => f[t].multiplyQuaternions(f[s.bone], tail[k]));
      });
    }
  }

  /** How far the upper bone has to turn about its own length, in radians. A knee that bends backwards is put in front first. */
  private hinge(h: Hinge, f: Quat[]): number {
    const u = h.u.clone().applyQuaternion(f[h.upper]), d = h.f.clone().applyQuaternion(f[h.lower]), axis = h.axis.clone().applyQuaternion(f[h.upper]);
    let n = V().crossVectors(u, d);
    if (h.knee && n.dot(axis) < 0) {
      const line = u.clone().multiplyScalar(h.long[0]).addScaledVector(d, h.long[1]), whole = line.clone().normalize(), off = u.clone().addScaledVector(whole, -u.dot(whole)).multiplyScalar(h.long[0]);
      // Mirror only the backwards part, so a knee that points sideways does not jump.
      const front = V().crossVectors(axis, whole).normalize().negate(), back = off.dot(front);
      const knee = u.clone().multiplyScalar(h.long[0]).addScaledVector(front, -2 * back), shin = line.sub(knee).normalize();
      knee.normalize();
      f[h.upper].premultiply(Q().setFromUnitVectors(u, knee)); f[h.lower].premultiply(Q().setFromUnitVectors(d, shin));
      u.copy(knee); d.copy(shin); axis.copy(h.axis).applyQuaternion(f[h.upper]); n = V().crossVectors(u, d);
    }
    const bend = Math.atan2(n.length(), u.dot(d));
    if (bend < 0.05) return 0;
    n.normalize();
    // In a nearly straight limb the bend does not say which way it points.
    return Math.atan2(V().crossVectors(axis, n).dot(u), axis.dot(n)) * smoothstep(bend, 8 * RAD, 30 * RAD);
  }
}
