import { J, type PoseFrame } from '../types';

/**
 * Klay Thompson's and Ray Allen's jump shots, rebuilt from video and published measurements.
 * SHOTS.md lists every source and says which numbers are estimates.
 * Plain TypeScript with no page access, so it also runs on the phone.
 *
 * Axes as in PoseFrame: +x is the shooter's left, y is up, +z points at the basket. Metres and seconds.
 * Time 0 is the frame before the ball starts to dip, which is where the release stopwatch starts.
 */

export type V = [number, number, number];
export type ShooterId = 'klay' | 'ray';
type Key = [t: number, value: number, slope?: number];

export const BALL = 0.1195;
/** Straight on, with the shooter's toes just behind the NBA three-point line (7.24 m). */
export const RIM: V = [0, 3.05, 7.5];
export const START = -0.9;
export const END = 3.1;
const G = 9.81;

/** The Blender athlete's own bones, for a height of 1.684 m. */
const REST = 1.684;
const L = { upper: 0.2845, fore: 0.2333, hand: 0.107, thigh: 0.4499, shin: 0.3819, trunk: 0.4503, hip: 0.092, shoulder: 0.166 };

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V, b: V): V => add(a, b, -1);
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => mul(a, 1 / (Math.hypot(...a) || 1));
const mix = (a: V, b: V, k: number): V => add(mul(a, 1 - k), b, k);
const step = (t: number, a: number, b: number) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const UP: V = [0, 1, 0];
const facing = (yaw: number): V => [Math.sin(yaw), 0, Math.cos(yaw)];
const leftOf = (yaw: number): V => [Math.cos(yaw), 0, -Math.sin(yaw)];

/** A smooth curve through the keys that never overshoots them. A key may fix its own slope. */
export function track(...keys: Key[]): (t: number) => number {
  const n = keys.length, d = keys.slice(1).map((k, i) => (k[1] - keys[i][1]) / (k[0] - keys[i][0]));
  const m = keys.map((k, i) => {
    if (k[2] !== undefined) return k[2];
    if (i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0) return 0;
    const a = keys[i][0] - keys[i - 1][0], b = keys[i + 1][0] - keys[i][0];
    return (3 * (a + b)) / ((2 * b + a) / d[i - 1] + (b + 2 * a) / d[i]);
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], u = (t - keys[i][0]) / h, v = 1 - u;
    return keys[i][1] * v * v * (1 + 2 * u) + keys[i + 1][1] * u * u * (3 - 2 * u) + h * u * v * (m[i] * v - m[i + 1] * u);
  };
}

interface Shooter {
  name: string;
  height: number;
  /** Seconds from the start of the dip, read off the video frame by frame. `clear` is the coach's stopwatch. */
  at: { catch: number; low: number; set: number; takeoff: number; release: number; clear: number };
  /** Knee at the lowest point, jump height, distance between the ankles, how far he drifts forward in the air. */
  knee: number; jump: number; stance: number; drift: number;
  /** How far the legs swing in front of the hips in the air. */
  kick: number;
  /** Metres he stands back, so that the shoe in front stays behind the three-point line. */
  back: number;
  /** Ball's angle above level as it leaves. */
  launch: number;
  /** Turn to the left, in degrees: feet, hips, shoulders. */
  feet: number; hips: Key[]; shoulders: Key[];
  lean: Key[]; headTilt: number;
  /** Shooting arm. `lift`: upper arm, 0 down, 90 level, 180 up. `elbow`: 180 is straight. `cock`: wrist, + is bent back. */
  lift: Key[]; elbow: Key[]; cock: Key[];
  /** `aim`: which way the elbow points, + is right of the basket. `tilt`: forearm leaning in. `roll`: palm turned to the side of the ball. */
  aim: Key[]; tilt: Key[]; roll: Key[];
  guide: { pole: V; wrist: V; fingers: V; palm: V };
}

export const SHOOTERS: Record<ShooterId, Shooter> = {
  klay: {
    name: 'Klay Thompson', height: 1.98,
    at: { catch: -0.12, low: 0.05, set: 0.19, takeoff: 0.295, release: 0.435, clear: 0.49 },
    knee: 110, jump: 0.3, stance: 0.54, drift: 0.3, kick: 0.24, back: 0.06, launch: 51,
    feet: 24, hips: [[-0.4, 18], [0, 24], [0.3, 26], [0.6, 30]], shoulders: [[-0.4, 14], [0, 22], [0.3, 26], [0.6, 30]],
    lean: [[-0.9, 16], [-0.1, 24], [0.05, 25], [0.2, 11], [0.3, 1], [0.45, -7], [0.7, -4], [0.85, 10], [1.4, 4]], headTilt: 7,
    lift: [[-0.9, 14], [-0.1, 14], [0, 11], [0.045, 8], [0.12, 52], [0.19, 97], [0.3, 102], [0.36, 114], [0.435, 143], [0.54, 151], [1.35, 149], [1.95, 40], [2.4, 14]],
    elbow: [[-0.9, 104], [-0.1, 112], [0, 116], [0.045, 118], [0.12, 92], [0.19, 90], [0.3, 95], [0.36, 110], [0.435, 163], [0.48, 175], [1.35, 172], [1.95, 110], [2.4, 104]],
    cock: [[-0.9, 40], [0.045, 40], [0.12, 60], [0.19, 73], [0.34, 75], [0.39, 64], [0.435, 14], [0.49, -56], [0.56, -78], [1.35, -72], [1.95, 0], [2.4, 40]],
    aim: [[-0.9, 0], [0.045, 0], [0.19, 17], [0.33, 15], [0.435, 2], [1.35, 1]],
    tilt: [[-0.9, 26], [0.045, 26], [0.19, 24], [0.34, 22], [0.43, 2], [1.35, 0], [1.95, 26]],
    roll: [[-0.9, 58], [0.045, 58], [0.17, 6], [0.4, 0], [1.35, 0], [1.95, 58]],
    guide: { pole: [0.85, -0.55, 0.05], wrist: [0.03, 0.43, 0.27], fingers: [0.12, 1, 0.1], palm: [-0.85, -0.05, 0.5] },
  },
  ray: {
    name: 'Ray Allen', height: 1.96,
    at: { catch: -0.1, low: 0.21, set: 0.47, takeoff: 0.44, release: 0.7, clear: 0.74 },
    knee: 108, jump: 0.38, stance: 0.46, drift: 0.26, kick: 0.2, back: 0.02, launch: 48,
    feet: 15, hips: [[-0.4, 8], [0.1, 15], [0.44, 18], [0.8, 34]], shoulders: [[-0.4, 6], [0.1, 14], [0.44, 18], [0.8, 32]],
    lean: [[-0.9, 16], [0, 30], [0.17, 33], [0.3, 20], [0.44, 2], [0.62, -6], [0.95, -3], [1.12, 12], [1.7, 4]], headTilt: 0,
    lift: [[-0.9, 18], [-0.1, 20], [0, 18], [0.16, 12], [0.26, 30], [0.33, 64], [0.4, 98], [0.47, 116], [0.61, 120], [0.65, 127], [0.7, 145], [0.8, 153], [1.6, 151], [2.2, 40], [2.6, 18]],
    elbow: [[-0.9, 108], [-0.1, 120], [0, 128], [0.16, 158], [0.26, 140], [0.33, 126], [0.4, 113], [0.47, 110], [0.61, 112], [0.65, 126], [0.7, 164], [0.745, 176], [1.6, 173], [2.2, 112], [2.6, 108]],
    cock: [[-0.9, 40], [0, 30], [0.16, 22], [0.33, 44], [0.4, 60], [0.47, 74], [0.62, 75], [0.66, 60], [0.7, 14], [0.75, -56], [0.82, -76], [1.6, -70], [2.2, 0], [2.6, 40]],
    aim: [[-0.9, 0], [0.16, -4], [0.26, -10], [0.47, 0], [1.6, 0]],
    tilt: [[-0.9, 26], [0.16, 24], [0.33, 18], [0.47, 22], [0.62, 21], [0.69, 2], [1.6, 0], [2.2, 26]],
    roll: [[-0.9, 58], [0.16, 58], [0.42, 6], [0.6, 0], [1.6, 0], [2.2, 58]],
    guide: { pole: [1, -0.55, 0.1], wrist: [0.07, 0.42, 0.28], fingers: [0.35, 0.45, 0.8], palm: [-0.7, -0.5, 0.35] },
  },
};

interface Ankle { at: V; dir: V; up: V }

function build(s: Shooter) {
  const S = s.height / REST, { at } = s, tk = (k: Key[], scale = 1) => track(...k.map(([t, v, m]): Key => [t, v * scale, m]));
  const trk = {
    hips: tk(s.hips, Math.PI / 180), shoulders: tk(s.shoulders, Math.PI / 180), lean: tk(s.lean, Math.PI / 180),
    lift: tk(s.lift, Math.PI / 180), elbow: tk(s.elbow, Math.PI / 180), cock: tk(s.cock, Math.PI / 180),
    aim: tk(s.aim, Math.PI / 180), tilt: tk(s.tilt, Math.PI / 180), roll: tk(s.roll, Math.PI / 180),
  };
  const F = facing(rad(s.feet)), W = leftOf(rad(s.feet));
  // He lands with his knees a little bent, so his hips are lower than when he left the floor.
  const v0 = Math.sqrt(2 * G * s.jump), sink = 0.075, v1 = Math.sqrt(v0 * v0 + 2 * G * sink);
  const land = at.takeoff + (v0 + v1) / G, rate = s.drift / (land - at.takeoff);

  // Heel lift, in radians: up on the toes to leave the floor, toes pointed in the air, toes first on landing.
  const pitch = track([START, 0], [at.low, 0.06], [at.low + 0.75 * (at.takeoff - at.low), 0.12], [at.takeoff, 0.9], [at.takeoff + 0.12, 0.76], [land - 0.06, 0.4], [land, 0.32], [land + 0.09, 0]);
  /** Ankle of a foot whose toes stand at `toe`, with the heel lifted by `lift`. */
  const stand = (toe: V, lift: number, yaw: number): Ankle => {
    const f = facing(yaw), dir = add(mul(f, Math.cos(lift)), UP, -Math.sin(lift)), up = add(mul(UP, Math.cos(lift)), f, Math.sin(lift));
    return { at: add(add(toe, dir, -0.174 * S), up, 0.058 * S), dir, up };
  };
  const toeOut = rad(5), side = (k: 1 | -1) => ({ yaw: rad(s.feet) + k * toeOut, out: mul(W, (k * s.stance) / 2) });
  /** He steps in left, right: the right foot is the last one down, just before or as the ball drops. */
  const plant = { 1: at.catch - 0.14, [-1]: at.low - 0.12 } as Record<1 | -1, number>;
  const before = (k: 1 | -1, t: number): Ankle => {
    const { yaw, out } = side(k), u = step(t, plant[k] - 0.24, plant[k]);
    const toe = add(add(out, F, 0.13 * S - 0.32 * (1 - u)), UP, 0.012 * S + 0.07 * Math.sin(Math.PI * u));
    return stand(toe, pitch(t) + 0.35 * Math.sin(Math.PI * u), yaw);
  };
  const after = (k: 1 | -1, t: number): Ankle => {
    const { yaw, out } = side(k);
    return stand(add(add(mul(out, 1.04), F, 0.13 * S + s.drift + 0.12), UP, 0.012 * S), pitch(t), yaw);
  };

  const hipAt = (pelvis: V, k: 1 | -1, t: number) => add(pelvis, leftOf(trk.hips(t)), k * L.hip * S);
  /** Height of the pelvis that bends the knees to `knee` degrees over these feet. */
  const heightFor = (knee: number, t: number, along: number, foot: typeof before) => {
    const a = L.thigh * S, b = L.shin * S, reach = a * a + b * b - 2 * a * b * Math.cos(rad(knee));
    const one = (k: 1 | -1) => {
      const h = hipAt(mul(F, along), k, t), f = foot(k, t).at;
      return f[1] + Math.sqrt(Math.max(0.01, reach - (h[0] - f[0]) ** 2 - (h[2] - f[2]) ** 2));
    };
    return (one(1) + one(-1)) / 2;
  };
  const off = 0.03, end = off + s.drift;
  const along = track([START, -0.42], [at.catch, -0.17], [at.low, -0.11, 0.25], [at.takeoff, off, rate], [land, end, rate], [land + 0.25, end + 0.05], [land + 0.7, end + 0.09]);
  const ready = heightFor(146, plant[-1] + 0.01, -0.15, before), off0 = heightFor(158, at.takeoff, off, before);
  const height = track([START, ready], [at.catch, ready - 0.02], [at.low, heightFor(s.knee, at.low, -0.11, before), 0],
    [at.takeoff, off0, v0], [land, off0 - sink, -v1], [land + 0.17, heightFor(138, land + 0.17, end + 0.04, after), 0], [land + 0.75, heightFor(164, land + 0.75, end + 0.09, after)]);
  const pelvis = (t: number): V => add(mul(F, along(t)), UP, height(t));

  // In the air the feet hang from the hips: from where they pushed off, out in front, then under him to land.
  // The push does not stop dead at take-off: the legs still stretch for the first hundredths of a second.
  const swing = ([1, -1] as const).map((k) => {
    const leg = (t: number) => sub(before(k, t).at, hipAt(pelvis(t), k, t)), from = leg(at.takeoff), push = mul(sub(from, leg(at.takeoff - 0.002)), 500), out1 = add(from, push, 0.008), to = sub(after(k, land).at, hipAt(pelvis(land), k, land));
    const mid = at.takeoff + 0.62 * (land - at.takeoff), out = add(add(mul(F, s.kick * S), side(k).out, 0.18), UP, -(L.thigh + L.shin) * S * 0.955);
    return ([0, 1, 2] as const).map((i) => track([at.takeoff, from[i], push[i]], [at.takeoff + 0.016, out1[i], 0], [mid, out[i]], [land, to[i]]));
  });
  const ankle = (k: 1 | -1, t: number): Ankle => {
    if (t <= at.takeoff) return before(k, t);
    if (t >= land) return after(k, t);
    const f = stand([0, 0, 0], pitch(t), side(k).yaw), w = swing[k === 1 ? 0 : 1];
    return { ...f, at: add(hipAt(pelvis(t), k, t), [w[0](t), w[1](t), w[2](t)]) };
  };
  const home: V = [0, 0, -s.back];
  return { s, S, trk, land, hipAt, v0, pelvis: (t: number) => add(pelvis(t), home), ankle: (k: 1 | -1, t: number): Ankle => { const a = ankle(k, t); return { ...a, at: add(a.at, home) }; } };
}

/**
 * Middle joint of a two-bone limb that bends toward `pole`. `end` is pulled in if it is out of reach.
 * `soft` eases the last part of the reach, so the joint does not snap open when the limb was straight.
 */
function bend(from: V, end: V, a: number, b: number, pole: V, soft = 0): [mid: V, end: V] {
  const d = sub(end, from), full = (a + b) * 0.9995, far = Math.hypot(...d), ease = full * soft, over = far - full + ease;
  const len = soft && over > 0 ? full - ease * Math.exp(-over / ease) : Math.min(far, full), dir = unit(d);
  const x = (a * a - b * b + len * len) / (2 * len), y = Math.sqrt(Math.max(0, a * a - x * x));
  return [add(add(from, dir, x), unit(add(pole, dir, -dot(pole, dir))), y), add(from, dir, len)];
}

type Built = ReturnType<typeof build>;
const built = new Map<ShooterId, Built & { flight: Flight }>();
interface Flight { from: V; v: V; hoop: number; turn: V; held: V; push: V }
/** The last part of the push, in seconds: the ball rolls up the fingers and gains its launch speed evenly. */
const ROLL = 0.05;

function get(id: ShooterId) {
  let b = built.get(id);
  if (!b) {
    const r = build(SHOOTERS[id]), t0 = r.s.at.release - ROLL, held = body(r, t0).ball, push = mul(sub(held, body(r, t0 - 0.002).ball), 500);
    let from = held, v = push, flat: V = UP, d = 0, speed = 0; const a = rad(r.s.launch);
    // The one speed that reaches the middle of the rim at this launch angle. It also moves the point where the ball leaves, so go round a few times.
    for (let i = 0; i < 8; i++) {
      from = add(held, add(push, v), ROLL / 2); flat = [RIM[0] - from[0], 0, RIM[2] - from[2]]; d = Math.hypot(...flat);
      speed = Math.sqrt((G * d * d) / (2 * Math.cos(a) ** 2 * (d * Math.tan(a) - (RIM[1] - from[1]))));
      v = add(mul(unit(flat), speed * Math.cos(a)), UP, speed * Math.sin(a));
    }
    from = add(held, add(push, v), ROLL / 2);
    b = { ...r, flight: { from, v, hoop: r.s.at.release + d / (speed * Math.cos(a)), turn: unit(cross(flat, UP)), held, push } };
    built.set(id, b);
  }
  return b;
}

/** Everything about the shooter at time t, with the ball where his shooting hand holds it. */
function body(b: Built, t: number) {
  const { s, S, trk } = b, joints = new Array<number>(99).fill(0);
  const put = (i: number, p: V) => { joints[i * 3] = p[0]; joints[i * 3 + 1] = p[1]; joints[i * 3 + 2] = p[2]; };
  const pelvis = b.pelvis(t), stretch = 0.028 * step(t, s.at.takeoff - 0.04, s.at.takeoff + 0.01) * (1 - step(t, b.land, b.land + 0.12));
  let low = Infinity;
  for (const [k, h, kn, an, he, to] of [[1, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot], [-1, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot]] as const) {
    const hip = b.hipAt(pelvis, k, t), foot = b.ankle(k, t);
    // Klay's right knee falls in toward the left one. Ray's knees follow his toes.
    const pole = facing(rad(s.feet) + (k === 1 ? 0.1 : s === SHOOTERS.klay ? 0.16 : -0.06));
    const [knee, ankle] = bend(hip, foot.at, L.thigh * S, L.shin * S, pole, stretch);
    const heel = add(add(ankle, foot.dir, -0.042 * S), foot.up, -0.048 * S), toe = add(add(ankle, foot.dir, 0.174 * S), foot.up, -0.058 * S);
    put(h, hip); put(kn, knee); put(an, ankle); put(he, heel); put(to, toe);
    low = Math.min(low, heel[1], toe[1]);
  }

  const turn = trk.shoulders(t), lean = trk.lean(t), front = facing(turn), left = leftOf(turn);
  const spine = add(mul(UP, Math.cos(lean)), facing((turn + trk.hips(t)) / 2), Math.sin(lean));
  const chest = add(pelvis, spine, L.trunk * S);
  const lift = trk.lift(t), rise = 0.05 * S * step(deg(lift), 60, 150);
  const rs = add(add(chest, left, -L.shoulder * S), UP, rise), ls = add(add(chest, left, L.shoulder * S), UP, rise * 0.7);
  put(J.leftShoulder, ls); put(J.rightShoulder, rs);

  // The head faces the basket the whole time, and follows only part of the trunk's lean.
  const nod = lean * 0.35, look = facing(turn * 0.25), crown = add(mul(UP, Math.cos(nod)), look, Math.sin(nod));
  const roll = rad(s.headTilt) * step(t, s.at.set - 0.1, s.at.set), hu = unit(add(crown, leftOf(turn * 0.25), Math.sin(roll)));
  const hl = unit(cross(hu, look)), hf = cross(hl, hu);
  const ears = add(add(chest, hu, 0.2268 * S), hf, 0.033 * S);
  put(J.leftEar, add(ears, hl, 0.091 * S)); put(J.rightEar, add(ears, hl, -0.091 * S)); put(J.nose, add(add(ears, hf, 0.139 * S), hu, -0.033 * S));

  // Shooting arm, joint by joint. Angles run from straight down, through forward, to straight up and back.
  const aim = trk.aim(t), A: V = [-Math.sin(aim), 0, Math.cos(aim)], q = cross(UP, A), flex = Math.PI - trk.elbow(t), tilt = trk.tilt(t), cock = trk.cock(t), rollR = trk.roll(t);
  const u = add(mul(A, Math.sin(lift)), UP, -Math.cos(lift)), p = add(mul(A, Math.cos(lift)), UP, Math.sin(lift));
  const w = add(mul(p, Math.cos(tilt)), q, Math.sin(tilt));
  const f = add(mul(u, Math.cos(flex)), w, Math.sin(flex)), fp = add(mul(w, Math.cos(flex)), u, -Math.sin(flex));
  const back = add(mul(fp, Math.cos(rollR)), cross(f, fp), Math.sin(rollR));
  const fingers = add(mul(f, Math.cos(cock)), back, Math.sin(cock)), palm = add(mul(f, Math.sin(cock)), back, -Math.cos(cock));
  const elbow = add(rs, u, L.upper * S), wrist = add(elbow, f, L.fore * S);
  const ball = add(add(wrist, fingers, 0.105 * S), palm, BALL + 0.018 * S);
  put(J.rightElbow, elbow);
  hand('right', wrist, fingers, palm);

  // Guide hand: on the side of the ball, then off it just before release.
  const up = step(t, s.at.low, s.at.set) * (1 - step(t, b.land + 0.45, b.land + 1.05)), free = step(t, s.at.release - 0.1, s.at.release + 0.03) * (1 - step(t, b.land + 0.45, b.land + 1.05));
  // The shooting wrist snaps down after the release. The guide hand must not be dragged along, so for it the wrist stays as it was.
  const calm = trk.cock(Math.min(t, s.at.release)) * (1 - step(t, b.land, b.land + 0.45)) + cock * step(t, b.land, b.land + 0.45);
  const there = add(add(wrist, add(mul(f, Math.cos(calm)), back, Math.sin(calm)), 0.105 * S), add(mul(f, Math.sin(calm)), back, -Math.cos(calm)), BALL + 0.018 * S);
  const on = unit(mix([0.93, -0.3, 0.1], [0.97, -0.05, 0.22], up)), g = s.guide;
  const away = add(add(add(ls, left, g.wrist[0]), UP, g.wrist[1]), front, g.wrist[2]);
  const flick = step(t, s.at.release - 0.02, s === SHOOTERS.ray ? s.at.release + 0.09 : b.land);
  const gp = unit(mix(mul(on, -1), g.palm, free * flick)), gf0 = mix(mix([0, 0.3, 0.95], [0.02, 0.97, -0.15], up), g.fingers, free * flick);
  const gf = unit(add(gf0, gp, -dot(gf0, gp)));
  const held = add(add(there, on, BALL + 0.018 * S), gf, -0.105 * S);
  const [le, lw] = bend(ls, mix(held, away, free), L.upper * S, L.fore * S, add(add(mul(left, g.pole[0]), UP, g.pole[1]), front, g.pole[2]), 0.12);
  put(J.leftElbow, le);
  hand('left', lw, gf, gp);

  /** Index and little finger say which way the palm faces. */
  function hand(which: 'left' | 'right', at: V, fingers: V, palm: V) {
    const thumb = which === 'right' ? cross(fingers, palm) : cross(palm, fingers), [i, pinky, w] = which === 'right' ? [J.rightIndex, 18, J.rightWrist] : [J.leftIndex, 17, J.leftWrist];
    put(w, at); put(i, add(add(at, fingers, L.hand * S), thumb, 0.03 * S)); put(pinky, add(add(at, fingers, L.hand * S), thumb, -0.03 * S));
  }
  return { joints, ball, footHeight: Math.max(0, low - 0.012 * S) };
}

export interface ShotFrame {
  pose: PoseFrame;
  /** Centre of the ball. */
  ball: V;
  /** How far the ball has turned, in radians, and the axis it turns about. */
  spin: number;
  axis: V;
  /** Seconds since the ball went through the rim, or null before that. */
  scored: number | null;
}

/** How firmly each hand is on the ball: 1 is holding it, 0 is off it. The guide hand leaves first. */
export function grip(id: ShooterId, t: number) {
  const { at } = SHOOTERS[id], on = step(t, at.catch - 0.12, at.catch + 0.02);
  return { right: on * (1 - step(t, at.release - 0.01, at.release + 0.15)), left: on * (1 - step(t, at.release - 0.045, at.release + 0.05)) };
}

const PASS: V = [3.4, 1.5, 4.6];

export function shotFrame(id: ShooterId, t: number): ShotFrame {
  const b = get(id), { at } = b.s, { from, v, hoop, turn } = b.flight, now = body(b, t);
  const pose: PoseFrame = { t: t * 1000, joints: now.joints, footHeight: now.footHeight };
  if (t < at.catch) { // the pass on its way to him
    const u = (at.catch - t) / (at.catch - START), hands = body(b, at.catch).ball;
    return { pose, ball: add(mix(hands, PASS, u), UP, 1.1 * u * (1 - u)), spin: -9 * u, axis: turn, scored: null };
  }
  if (t <= at.release - ROLL) return { pose, ball: now.ball, spin: 0, axis: turn, scored: null };
  if (t <= at.release) { const { held, push } = b.flight, d = t - at.release + ROLL; return { pose, ball: add(add(held, push, d), sub(v, push), (d * d) / (2 * ROLL)), spin: 0, axis: turn, scored: null }; }
  const spin = (Math.min(t, hoop) - at.release + 0.35 * Math.max(0, t - hoop)) * 2 * Math.PI * 2; // two backward turns a second, slower after the net
  if (t <= hoop) { const d = t - at.release; return { pose, ball: add(add(from, v, d), UP, -0.5 * G * d * d), spin, axis: turn, scored: null }; }
  // Through the net, which takes most of its speed, then it bounces.
  let d = t - hoop, y = RIM[1] - 0.065, vy = (v[1] - G * (hoop - at.release)) * 0.45;
  const slip = Math.exp(-d / 0.02), flat = mul([v[0], 0, v[2]], 0.04 * d + d * Math.exp(-d / 0.03));
  for (let i = 0; i < 6; i++) {
    const hit = (vy + Math.sqrt(vy * vy + 2 * G * (y - BALL))) / G;
    if (d < hit) break;
    d -= hit; vy = 0.72 * (G * hit - vy); y = BALL;
  }
  return { pose, ball: add([RIM[0], y + vy * d - 0.5 * G * d * d + 0.065 * slip, RIM[2]], flat), spin, axis: turn, scored: t - hoop };
}

const at = (f: PoseFrame, i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const corner = (a: V, b: V, c: V) => deg(Math.acos(Math.min(1, Math.max(-1, dot(unit(sub(a, b)), unit(sub(c, b)))))));

/** The angles the studies report, read back off a finished frame. Degrees, right side. */
export function measure(f: PoseFrame) {
  const p = (i: number) => at(f, i), arm = sub(p(J.rightWrist), p(J.rightShoulder)), trunk = sub(mix(p(J.leftHip), p(J.rightHip), 0.5), mix(p(J.leftShoulder), p(J.rightShoulder), 0.5));
  return {
    knee: corner(p(J.rightHip), p(J.rightKnee), p(J.rightAnkle)),
    hip: corner(p(J.rightShoulder), p(J.rightHip), p(J.rightKnee)),
    elbow: corner(p(J.rightShoulder), p(J.rightElbow), p(J.rightWrist)),
    upperArm: deg(Math.acos(dot(unit(sub(p(J.rightElbow), p(J.rightShoulder))), unit(trunk)))),
    armUp: deg(Math.asin(unit(arm)[1])),
  };
}

export const landing = (id: ShooterId) => get(id).land;
export const through = (id: ShooterId) => get(id).flight.hoop;
