import * as THREE from 'three';
import { J, type PoseFrame } from '../types';

/** What the model file says about itself. Written by web/scripts/athlete.py. */
export interface Model {
  vertices: number; triangles: number; box: number; mats: string[]; seg: string[];
  at: { pos: number; nor: number; idx: number; wgt: number; tri: number };
  rest: Record<string, [number, number, number]>;
}

export const SEG = {
  hips: 0, waist: 1, chest: 2, neck: 3, head: 4,
  left: { clav: 5, arm: 6, fore: 7, hand: 8, thigh: 9, shin: 10, foot: 11 },
  right: { clav: 13, arm: 14, fore: 15, hand: 16, thigh: 17, shin: 18, foot: 19 },
} as const;
/** Half-way parts at the hips, knees, shoulders and elbows. They turn half as far, which keeps a bent joint round. */
const HALF: [part: number, from: number, to: number][] = [[21, 0, 9], [25, 0, 17], [22, 9, 10], [26, 17, 18], [23, 5, 6], [27, 13, 14], [24, 6, 7], [28, 14, 15]];
/** The loose ends of the headband. */
export const TAIL = 12;
export const SEGMENTS = 29;

const V = THREE.Vector3, UP = new V(0, 1, 0);
const HEAD_MIDDLE = new V(0, 1.662, 0.012), HEAD_ROOM = 0.2;
/** Which way the headband ends point in the model's rest position. */
const LOOSE = new V(0, -0.72, -0.69).normalize();
const v = () => new V();

/** Lying flat is 1, standing or crouching is 0. */
export function lyingDown(up: THREE.Vector3) { return 1 - THREE.MathUtils.smoothstep(Math.abs(up.y), 0.4, 0.62); }

/** A right-handed frame from a main direction and a second one that is only roughly square to it. */
function frame(main: THREE.Vector3, second: THREE.Vector3, out = new THREE.Matrix4()) {
  const a = main.clone().normalize(), b = second.clone().addScaledVector(a, -second.dot(a));
  if (b.lengthSq() < 1e-8) b.set(a.y, -a.x, 0).addScaledVector(a, 0);
  b.normalize();
  return out.makeBasis(a, b, v().crossVectors(a, b));
}

interface Rest { at: THREE.Vector3; inv: THREE.Matrix4 }

/**
 * Turns 33 tracked joints into one turn and place for each part of the model.
 * Only directions come from the tracking. Lengths are the model's own, so a noisy frame can never stretch a limb.
 */
export class Skeleton {
  readonly turn: THREE.Quaternion[] = Array.from({ length: SEGMENTS }, () => new THREE.Quaternion());
  readonly at: THREE.Vector3[] = Array.from({ length: SEGMENTS }, v);
  private aim: THREE.Quaternion[] = Array.from({ length: SEGMENTS }, () => new THREE.Quaternion());
  private rest: Rest[] = [];
  private parent: number[] = [];
  private started = false;
  private last = { t: 0, at: new V() };
  private wind = new V();
  /** Points under the shoes and palms that may touch the floor, in rest position. */
  private soles: [number, THREE.Vector3][] = [];
  private palms: [number, THREE.Vector3][] = [];
  private ankles: [number, THREE.Vector3][] = [];

  constructor(m: Model) {
    const p = (k: string) => new V(...m.rest[k]);
    const set = (i: number, parent: number, at: THREE.Vector3, main: THREE.Vector3, second: THREE.Vector3) => {
      this.rest[i] = { at, inv: frame(main, second).invert() };
      this.parent[i] = parent;
    };
    const X = new V(1, 0, 0);
    set(SEG.hips, -1, p('hips'), UP, X);
    set(SEG.waist, SEG.hips, p('spine_1'), UP, X);
    set(SEG.chest, SEG.waist, p('spine_4'), UP, X);
    set(SEG.neck, SEG.chest, p('neck_1'), p('head').sub(p('neck_1')), X);
    set(SEG.head, SEG.neck, p('head'), UP, X);
    for (const s of ['left', 'right'] as const) {
      const g = SEG[s], q = (k: string) => p(`${s}_${k}`), hinge = new V(0, s === 'left' ? -1 : 1, 0);
      set(g.clav, SEG.chest, q('shoulder_1'), q('arm').sub(q('shoulder_1')), hinge);
      set(g.arm, g.clav, q('arm'), q('forearm').sub(q('arm')), hinge);
      set(g.fore, g.arm, q('forearm'), q('hand').sub(q('forearm')), hinge);
      set(g.hand, g.fore, q('hand'), q('handMidEnd').sub(q('hand')), hinge);
      set(g.thigh, SEG.hips, q('upLeg'), q('leg').sub(q('upLeg')), X);
      set(g.shin, g.thigh, q('leg'), q('foot').sub(q('leg')), X);
      set(g.foot, g.shin, q('foot'), new V(0, 0, 1), X);
      const x = q('foot').x, z = Math.sign(x);
      for (const [dx, y, dz] of [[0, 0, -0.086], [0.05 * z, 0, 0.09], [-0.03 * z, 0, 0.09], [0.02 * z, 0.012, 0.17]]) this.soles.push([g.foot, new V(x + dx, y, dz)]);
      this.palms.push([g.hand, new V(z * 0.78, 1.374, 0.01)], [g.hand, new V(z * 0.88, 1.38, 0.02)]);
      this.ankles.push([g.foot, q('foot')]);
    }
    this.rest[TAIL] = { at: new V(0, 1.742, -0.18), inv: new THREE.Matrix4() };
    this.rest[20] = { at: v(), inv: new THREE.Matrix4() };
    for (const [i, , to] of HALF) this.rest[i] = { at: this.rest[to].at, inv: new THREE.Matrix4() };
  }

  /** Where a point of the model in its rest position is now. */
  where(seg: number, rest: THREE.Vector3, out = v()) {
    return out.copy(rest).sub(this.rest[seg].at).applyQuaternion(this.turn[seg]).add(this.at[seg]);
  }

  matrix(seg: number, out: THREE.Matrix4) {
    const r = this.rest[seg].at, t = this.at[seg], q = this.turn[seg];
    const shift = r.clone().applyQuaternion(q);
    return out.makeRotationFromQuaternion(q).setPosition(t.x - shift.x, t.y - shift.y, t.z - shift.z);
  }

  /** follow: 1 takes the new frame at once, lower values glide toward it. */
  pose(f: PoseFrame, follow = 1) {
    const at = (i: number) => new V(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    const mid = (a: number, b: number) => at(a).lerp(at(b), 0.5);
    const aim = (i: number, main: THREE.Vector3, second: THREE.Vector3) => {
      this.aim[i].setFromRotationMatrix(frame(main, second).multiply(this.rest[i].inv));
    };
    const hips = mid(J.leftHip, J.rightHip), chest = mid(J.leftShoulder, J.rightShoulder);
    const spine = chest.clone().sub(hips).normalize();
    const hipX = at(J.leftHip).sub(at(J.rightHip)).normalize(), chestX = at(J.leftShoulder).sub(at(J.rightShoulder)).normalize();
    if (chestX.dot(hipX) < 0) chestX.copy(hipX);
    const front = v().crossVectors(hipX, spine).normalize();

    // A real back bends: the more the hips fold, the more the pelvis tips and the chest curls over.
    const knees = mid(J.leftKnee, J.rightKnee).sub(hips).normalize();
    const fold = THREE.MathUtils.clamp(1 + knees.dot(spine), 0, 1.2);
    const flat = lyingDown(spine);
    const curl = 0.2 * fold * (1 - flat);
    aim(SEG.hips, spine.clone().addScaledVector(front, -curl * 0.9), hipX);
    aim(SEG.waist, spine.clone().addScaledVector(front, -curl * 0.2), hipX.clone().lerp(chestX, 0.5));
    aim(SEG.chest, spine.clone().addScaledVector(front, curl), chestX);

    const chestFront = v().crossVectors(chestX, spine).normalize();
    const ears = mid(J.leftEar, J.rightEar), look = at(J.nose).sub(ears);
    if (look.lengthSq() < 1e-6) look.copy(chestFront);
    look.normalize().addScaledVector(chestX, -look.dot(chestX) * 0.5).normalize();
    const crown = v().crossVectors(look, chestX).normalize();
    aim(SEG.neck, spine.clone().multiplyScalar(0.55).add(crown.clone().multiplyScalar(0.45)).addScaledVector(chestFront, 0.24), chestX);
    aim(SEG.head, crown, v().crossVectors(crown, look));

    for (const s of ['left', 'right'] as const) {
      const g = SEG[s], n = s === 'left', j = n
        ? { sh: J.leftShoulder, el: J.leftElbow, wr: J.leftWrist, ix: J.leftIndex, hip: J.leftHip, kn: J.leftKnee, an: J.leftAnkle, he: J.leftHeel, to: J.leftFoot }
        : { sh: J.rightShoulder, el: J.rightElbow, wr: J.rightWrist, ix: J.rightIndex, hip: J.rightHip, kn: J.rightKnee, an: J.rightAnkle, he: J.rightHeel, to: J.rightFoot };
      const upper = at(j.el).sub(at(j.sh)).normalize(), fore = at(j.wr).sub(at(j.el)).normalize();
      // The elbow's hinge. When the arm is straight it cannot be seen, so the shoulder decides.
      const side = Math.abs(upper.dot(chestX));
      const usual = chestX.clone().multiplyScalar(-(1 - side)).addScaledVector(spine, (n ? -1 : 1) * side);
      const seen = v().crossVectors(upper, fore);
      const elbow = usual.multiplyScalar(0.35).add(seen.dot(usual) > -0.05 ? seen : v());
      aim(g.arm, upper, elbow);
      aim(g.fore, fore, elbow);
      const hand = at(j.ix).sub(at(j.wr)).normalize();
      if (!(hand.dot(fore) > -0.2)) hand.copy(fore);
      const onFloor = flat * (1 - THREE.MathUtils.smoothstep(at(j.wr).y, 0.08, 0.2));
      hand.lerp(fore, 0.35 * (1 - onFloor)).normalize();
      if (onFloor > 0) hand.lerp(v().copy(spine).setY(0).normalize(), onFloor).normalize();
      // The palm faces the floor in a push-up, and the way the elbow bends otherwise.
      aim(g.hand, hand, elbow.normalize().lerp(new V(0, n ? -1 : 1, 0), onFloor));
      const lift = this.aim[SEG.chest].clone().slerp(this.aim[g.arm], 0.22);
      this.aim[g.clav].copy(lift);

      const thigh = at(j.kn).sub(at(j.hip)).normalize(), shin = at(j.an).sub(at(j.kn)).normalize();
      const bend = v().crossVectors(thigh, shin);
      const knee = hipX.clone().multiplyScalar(0.3).add(bend.dot(hipX) > 0 ? bend : v());
      aim(g.thigh, thigh, knee);
      aim(g.shin, shin, knee);
      const foot = at(j.to).sub(at(j.he));
      if (foot.lengthSq() < 1e-4) foot.copy(front);
      aim(g.foot, foot, knee.lerp(hipX, 0.6));
    }

    const k = this.started ? follow : 1;
    this.started = true;
    for (let i = 0; i < 21; i++) if (k >= 1) this.turn[i].copy(this.aim[i]); else this.turn[i].slerp(this.aim[i], k);
    this.chain();

    // In a push-up both the hands and the feet are on the floor, whatever the arm lengths say.
    if (flat > 0.02) {
      const toe = this.lowest(this.soles), palm = this.lowest(this.palms);
      const dx = palm.x - toe.x, dz = palm.z - toe.z, reach = Math.hypot(dx, dz);
      if (reach > 0.4) {
        const tilt = Math.atan2(palm.y - toe.y, reach) * flat;
        const q = new THREE.Quaternion().setFromAxisAngle(new V(-dz / reach, 0, dx / reach), -tilt);
        for (let i = 0; i < 21; i++) { this.turn[i].premultiply(q); this.at[i].applyQuaternion(q); }
      }
    }
    // Stand the model where the player's ankles are, with its lowest sole at the height that was measured.
    const a = mid(J.leftAnkle, J.rightAnkle), b = v();
    for (const [seg, p] of this.ankles) b.add(this.where(seg, p));
    b.multiplyScalar(0.5);
    const floor = this.lowest(this.soles).y;
    const move = new V(a.x - b.x, f.footHeight - floor, a.z - b.z);
    for (const p of this.at) p.add(move);
    for (const [i, from, to] of HALF) { this.turn[i].copy(this.turn[from]).slerp(this.turn[to], 0.5); this.at[i].copy(this.at[to]); }
    // The model's head is bigger than a person's. It never goes through the floor.
    const sunk = HEAD_ROOM - this.where(SEG.head, HEAD_MIDDLE).y;
    if (sunk > 0) this.at[SEG.head].y += sunk;
    this.hang(f.t);
  }

  /** The loose ends hang down from the knot, trail behind a moving head, and never go through it. */
  private hang(t: number) {
    const q = this.turn[SEG.head], knot = this.where(SEG.head, this.rest[TAIL].at), dt = t - this.last.t;
    if (dt > 0 && dt < 120) this.wind.lerp(knot.clone().sub(this.last.at).multiplyScalar(1000 / dt), 1 - Math.exp(-dt / 70));
    else if (dt !== 0) this.wind.set(0, 0, 0);
    this.last.t = t; this.last.at.copy(knot);
    const back = new V(0, 0, -1).applyQuaternion(q), want = new V(0, -1, 0).addScaledVector(this.wind, -0.45);
    want.addScaledVector(back, Math.max(0, 0.45 - want.dot(back))).addScaledVector(new V(0, -1, 0).applyQuaternion(q), 0.45).normalize();
    const now = LOOSE.clone().applyQuaternion(q);
    this.turn[TAIL].setFromUnitVectors(now, want).multiply(q);
    this.at[TAIL].copy(knot);
  }

  private chain() {
    this.at[0].set(0, 0, 0);
    for (let i = 1; i < 20; i++) {
      if (i === TAIL) continue;
      const up = this.parent[i];
      this.at[i].copy(this.rest[i].at).sub(this.rest[up].at).applyQuaternion(this.turn[up]).add(this.at[up]);
    }
  }

  private lowest(points: [number, THREE.Vector3][]) {
    let low = new V(0, Infinity, 0);
    for (const [seg, p] of points) { const w = this.where(seg, p); if (w.y < low.y) low = w; }
    return low;
  }
}
