import type { GameSpec, Punch } from './contract';
import type { HitKind } from './hits';
import { J, sideJoints, type HandSample, type PoseFrame, type Side } from './types';

/** Made-up arms that hit, with known speed and beat, for ?practice and for the tests. The page must say that they are made up. */
export interface HitPlan {
  /** Fastest turn of the forearm, in degrees a second. For a hook it is a little more, because the arm also goes round. */
  speed: number;
  /** From the start of this hit to the start of the next one, in milliseconds. */
  beat: number;
  /** Punch: which one, elbow angle at full reach, and how long the way back to the chin takes. The left foot is in front. */
  punch: Punch; reach: number; back: number;
}
export const GOOD_HIT: Record<HitKind, HitPlan> = {
  dink: { speed: 230, beat: 1900, punch: 'jab', reach: 0, back: 0 },
  punch: { speed: 850, beat: 800, punch: 'jab', reach: 172, back: 260 },
};

/** Directions of the upper arm and the forearm, in degrees: 0 hangs down, 90 points ahead, 180 points up. The last two turn them out to the side, minus is in across the body. */
export type ArmPose = readonly [upper: number, fore: number, upperOut: number, foreOut: number];
const HOME: Record<HitKind, ArmPose> = { dink: [20, 70, 0, 0], punch: [60, 190, 0, 0] };
const PEAK = 1.875;
const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (6 * u - 15) + 10));
type Key = { t: number; at: ArmPose };

export class Hitter {
  private keys: Record<Side, Key[]> = { left: [], right: [] };
  /** The moment each hit was fastest, and how fast that really was. */
  readonly truth: { at: number; speed: number; hand: Side }[] = [];
  count = 0;
  /** When the next one may start. */
  end = -Infinity;
  constructor(readonly kind: HitKind) {}

  hit(from: number, plan: Partial<HitPlan> = {}): this {
    const { kind } = this, p = { ...GOOD_HIT[kind], ...plan }, home = HOME[kind], hand: Side = kind === 'punch' && p.punch !== 'cross' ? 'left' : 'right';
    const path: [ArmPose, number][] = [];
    if (kind === 'dink') {
      const forward = (PEAK * 60_000) / p.speed;
      path.push([[0, 50, 0, 0], Math.max(330, forward * 0.8)], [[45, 110, 0, 0], forward], [home, Math.max(480, forward)]);
    } else {
      const bent = 180 - p.reach, out: ArmPose = p.punch === 'hook' ? [85, 90, 30, -75] : [95 - bent * 0.4, 95 + bent * 0.6, 0, 0];
      path.push([out, (PEAK * (home[1] - out[1]) * 1000) / p.speed], [home, p.back]);
    }
    const keys = this.keys[hand] = this.keys[hand].filter((k) => k.t < from);
    let t = from;
    keys.push({ t, at: home });
    path.forEach(([at, ms], i) => {
      if (i === (kind === 'dink' ? 1 : 0)) this.truth.push({ at: t + ms / 2, speed: p.speed, hand });
      keys.push({ t: t += ms, at });
    });
    this.count++;
    this.end = Math.max(kind === 'punch' ? 0 : t, from + p.beat - 10);
    return this;
  }

  pose(t: number, hand: Side = 'right'): ArmPose {
    const keys = this.keys[hand], i = keys.findIndex((k) => k.t > t);
    if (i < 0) return keys.length ? keys[keys.length - 1].at : hand === 'left' && this.kind === 'dink' ? [40, 150, 0, 0] : HOME[this.kind];
    if (i === 0) return keys[0].at;
    const a = keys[i - 1], b = keys[i], u = smooth((t - a.t) / (b.t - a.t)), m = (k: 0 | 1 | 2 | 3) => a.at[k] + (b.at[k] - a.at[k]) * u;
    return [m(0), m(1), m(2), m(3)];
  }

  /** What an AirPod under a wristband on that arm would send. */
  air(t: number, hand: Side = 'right'): HandSample {
    const [a, b] = [t - 2, t + 2].map((at) => { const p = this.pose(at, hand); return way(p[1], p[3]); });
    return { t, speed: (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 180) / Math.PI * 250 };
  }

  /** The forearm paths are also used by the AirPod simulation. Move their
   * shoulder anchors, keeping each wrist on its measured path. */
  on(f: PoseFrame): PoseFrame {
    const right = this.pose(f.t), left = this.pose(f.t, 'left');
    if (this.kind !== 'punch') return armsOf(f, right, left);
    const reach = (p: ArmPose) => Math.min(1, Math.max(0, (HOME.punch[1] - p[1]) / 90));
    // The hips lead the hands into the strike and settle after the return.
    const lead = reach(this.pose(f.t + 35, 'left')), rear = reach(this.pose(f.t + 35));
    const drive = Math.max(lead, rear), sway = Math.sin(f.t * 0.006);
    const lower = 0.082 + 0.008 * sway - 0.014 * drive;
    const step = 0.046 * drive + 0.009 * Math.sin(f.t * 0.004);
    const chest = 0.18 + 0.38 * reach(left) - 0.74 * reach(right);
    const j = f.joints.slice();
    const turn = (a: number, b: number, yaw: number, lean: number) => {
      const midX = (j[a * 3] + j[b * 3]) / 2, midZ = (j[a * 3 + 2] + j[b * 3 + 2]) / 2;
      const half = Math.hypot(j[a * 3] - midX, j[a * 3 + 2] - midZ);
      for (const i of [a, b]) {
        const side = i === a ? 1 : -1;
        j[i * 3] = midX + step + lean + side * half * Math.sin(yaw);
        j[i * 3 + 1] -= lower;
        j[i * 3 + 2] = midZ - side * half * Math.cos(yaw);
      }
    };
    turn(J.leftHip, J.rightHip, 0.13 + 0.16 * lead - 0.3 * rear, 0);
    turn(J.leftShoulder, J.rightShoulder, chest, 0.043 + drive * 0.025);
    for (let i = 0; i < J.leftShoulder; i++) {
      j[i * 3] += step + 0.055 + drive * 0.012;
      j[i * 3 + 1] -= lower + 0.025;
      j[i * 3 + 2] += 0.023 * (rear - lead);
    }
    // Keep both elbows tucked at guard and bring the punching arm into line.
    const tuck = (p: ArmPose): ArmPose => [p[0], p[1], p[2] - 13 * (1 - reach(p)), p[3]];
    const body = armsOf({ ...f, joints: j }, tuck(right), tuck(left), 0.34);
    for (const side of ['left', 'right'] as const) bendKnee(f.joints, body.joints, side);
    return body;
  }
}

/** Solve the knee forward of the hip-to-ankle axis, with the original thigh
 * and shin lengths. Neither foot slides when weight moves to the lead leg. */
function bendKnee(old: number[], j: number[], side: Side) {
  const s = sideJoints(side), h = 3 * s.hip, k = 3 * s.knee, a = 3 * s.ankle;
  const length = (i: number, n: number) => Math.hypot(old[i] - old[n], old[i+1] - old[n+1], old[i+2] - old[n+2]);
  const thigh = length(h, k), shin = length(k, a);
  const x = j[a] - j[h], y = j[a+1] - j[h+1], z = j[a+2] - j[h+2];
  const d = Math.hypot(x, y, z), plane = Math.hypot(x, y);
  if (!plane || !thigh || !shin) return;
  const along = (thigh ** 2 - shin ** 2 + d ** 2) / (2 * d);
  const bend = Math.sqrt(Math.max(0, thigh ** 2 - along ** 2)) / plane;
  j[k] = j[h] + x * along / d - y * bend;
  j[k+1] = j[h+1] + y * along / d + x * bend;
  j[k+2] = j[h+2] + z * along / d;
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Ahead, up, and out to the side. */
const way = (up: number, out: number) => [Math.sin(rad(up)) * Math.cos(rad(out)), -Math.cos(rad(up)), Math.sin(rad(up)) * Math.sin(rad(out))];

export function armsOf(f: PoseFrame, right: ArmPose, left: ArmPose, stance = 0): PoseFrame {
  const joints = f.joints.slice();
  for (const [side, pose] of [['right', right], ['left', left]] as const) {
    const s = sideJoints(side), sign = Math.sign(joints[s.shoulder * 3 + 2]) || 1;
    const put = (i: number, from: number, up: number, out: number, length: number) => way(up, out).forEach((v, k) => { joints[i * 3 + k] = joints[from * 3 + k] + v * length * (k === 2 ? sign : 1); });
    put(s.elbow, s.shoulder, pose[0], pose[2], 0.29);
    put(s.wrist, s.elbow, pose[1], pose[3], 0.26);
    const [index, pinky, thumb] = side === 'right' ? [J.rightIndex, 18, 22] : [J.leftIndex, 17, 21];
    put(index, s.wrist, pose[1], pose[3], 0.1); put(pinky, s.wrist, pose[1] - 12, pose[3], 0.09); put(thumb, s.wrist, pose[1] + 25, pose[3], 0.06);
    const [heel, toe] = side === 'right' ? [J.rightHeel, J.rightFoot] : [J.leftHeel, J.leftFoot], step = (side === 'left' ? 0.5 : -0.5) * stance;
    joints[s.knee * 3] += step / 2;
    for (const i of [s.ankle, heel, toe]) joints[i * 3] += step;
  }
  return { ...f, joints };
}

/** Attempt number n in this game: one mistake of each kind once a beat is there, then good ones. */
export function hitFor(spec: GameSpec, n: number, punch: Punch = 'jab'): Partial<HitPlan> {
  const kind = spec.exercise as HitKind, p = { ...GOOD_HIT[kind], punch }, wrong = spec.rules[n - 3]?.metric;
  if (wrong === 'handSpeed') p.speed = kind === 'dink' ? 480 : 360;
  if (wrong === 'speedOff') p.speed *= 1.45;
  if (wrong === 'beatOff' || wrong === 'gapMs') p.beat *= 1.6;
  if (wrong === 'elbowAngle') p.reach = 125;
  if (wrong === 'guardMs') p.back = 1300;
  if (wrong === 'rightPunch') p.punch = punch === 'cross' ? 'jab' : 'cross';
  return p;
}
