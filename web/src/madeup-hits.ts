import type { GameSpec } from './contract';
import type { HitKind } from './hits';
import { J, sideJoints, type HandSample, type PoseFrame } from './types';

/** A made-up arm that hits, with known speed and beat, for ?practice and for the tests. The page must say that it is made up. */
export interface HitPlan {
  /** Fastest turn of the forearm, in degrees a second. */
  speed: number;
  /** From the start of this hit to the start of the next one, in milliseconds. */
  beat: number;
  /** Punch: elbow angle at full reach, and how long the way back to the chin takes. */
  reach: number; back: number;
}
export const GOOD_HIT: Record<HitKind, HitPlan> = {
  dink: { speed: 230, beat: 1900, reach: 0, back: 0 },
  punch: { speed: 850, beat: 800, reach: 172, back: 260 },
};

/** Directions of the upper arm and the forearm in the side plane, in degrees. 0 hangs down, 90 points ahead, 180 points up. */
interface ArmPose { upper: number; fore: number }
const REST: Record<HitKind, ArmPose> = { dink: { upper: 20, fore: 70 }, punch: { upper: 60, fore: 190 } };
const PEAK = 1.875;
const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (6 * u - 15) + 10));

export class Hitter {
  private keys: { t: number; at: ArmPose }[] = [];
  /** The moment each hit was fastest, and how fast that really was. */
  readonly truth: { at: number; speed: number }[] = [];
  count = 0;
  /** When the next one may start. */
  end = -Infinity;
  constructor(readonly kind: HitKind) {}

  hit(from: number, plan: Partial<HitPlan> = {}): this {
    const { kind } = this, p = { ...GOOD_HIT[kind], ...plan }, rest = REST[kind];
    const path: [ArmPose, number][] = [];
    this.keys = this.keys.filter((k) => k.t < from);
    let t = from;
    if (kind === 'dink') {
      const forward = (PEAK * 60_000) / p.speed;
      path.push([{ upper: 0, fore: 50 }, Math.max(330, forward * 0.8)], [{ upper: 45, fore: 110 }, forward], [rest, Math.max(480, forward)]);
    } else {
      const bent = 180 - p.reach, out = { upper: 95 - bent * 0.4, fore: 95 + bent * 0.6 };
      path.push([out, (PEAK * (rest.fore - out.fore) * 1000) / p.speed], [rest, p.back]);
    }
    this.keys.push({ t, at: rest });
    path.forEach(([at, ms], i) => {
      if (i === (kind === 'dink' ? 1 : 0)) this.truth.push({ at: t + ms / 2, speed: p.speed });
      this.keys.push({ t: t += ms, at });
    });
    this.count++;
    this.end = Math.max(t, from + p.beat - 10);
    return this;
  }

  pose(t: number): ArmPose {
    const { keys } = this, i = keys.findIndex((k) => k.t > t);
    if (i < 0) return keys.length ? keys[keys.length - 1].at : REST[this.kind];
    if (i === 0) return keys[0].at;
    const a = keys[i - 1], b = keys[i], u = smooth((t - a.t) / (b.t - a.t));
    return { upper: a.at.upper + (b.at.upper - a.at.upper) * u, fore: a.at.fore + (b.at.fore - a.at.fore) * u };
  }

  /** What an AirPod under a wristband on that arm would send. */
  air(t: number): HandSample { return { t, speed: Math.abs(this.pose(t + 2).fore - this.pose(t - 2).fore) * 250 }; }
}

/** The same body with these arms. The right hand hits, the left one stays where it rests. */
export function armsOf(f: PoseFrame, hits: ArmPose, rest: ArmPose = { upper: 40, fore: 150 }): PoseFrame {
  const joints = f.joints.slice();
  for (const [side, pose] of [['right', hits], ['left', rest]] as const) {
    const s = sideJoints(side), put = (i: number, from: number, deg: number, length: number) => {
      const a = (deg * Math.PI) / 180;
      joints[i * 3] = joints[from * 3] + Math.sin(a) * length; joints[i * 3 + 1] = joints[from * 3 + 1] - Math.cos(a) * length; joints[i * 3 + 2] = joints[from * 3 + 2];
    };
    put(s.elbow, s.shoulder, pose.upper, 0.29);
    put(s.wrist, s.elbow, pose.fore, 0.26);
    const [index, pinky, thumb] = side === 'right' ? [J.rightIndex, 18, 22] : [J.leftIndex, 17, 21];
    put(index, s.wrist, pose.fore, 0.1); put(pinky, s.wrist, pose.fore - 12, 0.09); put(thumb, s.wrist, pose.fore + 25, 0.06);
  }
  return { ...f, joints };
}

/** Attempt number n in this game: one mistake of each kind once a beat is there, then good ones. */
export function hitFor(spec: GameSpec, n: number): Partial<HitPlan> {
  const kind = spec.exercise as HitKind, p = { ...GOOD_HIT[kind] }, wrong = spec.rules[n - 3]?.metric;
  if (wrong === 'handSpeed') p.speed = kind === 'dink' ? 480 : 340;
  if (wrong === 'speedOff') p.speed *= 1.45;
  if (wrong === 'beatOff' || wrong === 'gapMs') p.beat *= 1.6;
  if (wrong === 'elbowAngle') p.reach = 125;
  if (wrong === 'guardMs') p.back = 1300;
  return p;
}
