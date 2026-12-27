import { type Exercise, isHit, type JumpClip, type Rep } from '../contract';
import { J, type PoseFrame } from '../types';

/** Made-up movements, to show what a lesson asks for. Nobody did them, and nothing is measured from them. */

type P = [number, number];
/** Little fingers, in the same list of 33 joints. */
const LEFT_PINKY = 17, RIGHT_PINKY = 18;
const G = 9.81, RAD = Math.PI / 180;
// The model's own lengths, so its feet land exactly where these say.
const THIGH = 0.3968, SHIN = 0.4308, TRUNK = 0.508, UPPER = 0.2506, FORE = 0.2515, HEEL = 0.0771, TOE = 0.186;

interface Key {
  t: number;
  hip: P;
  /** Trunk lean from upright, in degrees. Forward is positive. */
  lean: number;
  /** Upper arm: -90 hangs, 0 points ahead, 90 points up, -160 is swung behind. */
  arm: number;
  elbow: number;
  /** Tip of the shoe, or null in the air, where `leg` gives the foot from the hip. */
  toe: P;
  /** How far the heel is lifted, in degrees. */
  heel: number;
  /** Head: 0 looks along the ground, positive looks down. */
  look: number;
}

/** Smooth through every key with no overshoot. */
function mix(keys: Key[], t: number, get: (k: Key) => number) {
  const n = keys.length;
  if (t <= keys[0].t) return get(keys[0]);
  if (t >= keys[n - 1].t) return get(keys[n - 1]);
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const slope = (k: number) => (get(keys[k + 1]) - get(keys[k])) / (keys[k + 1].t - keys[k].t);
  const tangent = (k: number) => {
    if (k === 0 || k === n - 1) return 0;
    const a = slope(k - 1), b = slope(k);
    if (a * b <= 0) return 0;
    const p = keys[k].t - keys[k - 1].t, q = keys[k + 1].t - keys[k].t;
    return (3 * (p + q)) / ((2 * q + p) / a + (q + 2 * p) / b);
  };
  const h = keys[i + 1].t - keys[i].t, u = (t - keys[i].t) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * get(keys[i]) + (u3 - 2 * u2 + u) * h * tangent(i) + (3 * u2 - 2 * u3) * get(keys[i + 1]) + (u3 - u2) * h * tangent(i + 1);
}

function knee(hip: P, ankle: P): P {
  const dx = ankle[0] - hip[0], dy = ankle[1] - hip[1], d = Math.hypot(dx, dy), r = Math.min(d, (THIGH + SHIN) * 0.9995);
  const along = (THIGH ** 2 - SHIN ** 2 + r * r) / (2 * r), out = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2));
  return [hip[0] + (dx / d) * along - (dy / d) * out, hip[1] + (dy / d) * along + (dx / d) * out];
}

function toFrame(t: number, k: Omit<Key, 't'>): PoseFrame {
  const joints = new Array<number>(99).fill(0);
  const put = (i: number, [x, y]: P, z: number) => { joints[i * 3] = x; joints[i * 3 + 1] = y; joints[i * 3 + 2] = z; };
  const polar = ([x, y]: P, deg: number, r: number): P => [x + Math.cos(deg * RAD) * r, y + Math.sin(deg * RAD) * r];
  const pitch = -k.heel;
  // The ankle sits behind and above the tip of the shoe, turned with the foot.
  const c = Math.cos(k.heel * RAD), s = Math.sin(k.heel * RAD);
  const ankle: P = [k.toe[0] - TOE * c + HEEL * s, k.toe[1] + HEEL * c + TOE * s];
  const reach = Math.hypot(ankle[0] - k.hip[0], ankle[1] - k.hip[1]), most = (THIGH + SHIN) * 0.998;
  const hip: P = reach > most ? [ankle[0] + ((k.hip[0] - ankle[0]) * most) / reach, ankle[1] + ((k.hip[1] - ankle[1]) * most) / reach] : k.hip;
  const kn = knee(hip, ankle), shoulder = polar(hip, 90 - k.lean, TRUNK);
  const el = polar(shoulder, k.arm, UPPER), wr = polar(el, k.arm + k.elbow, FORE), reachTo = k.arm + k.elbow * 1.05;
  // Palms face each other: the index finger leads and the little finger follows.
  const ix = polar(polar(wr, reachTo, 0.1), reachTo + 90, 0.03), little = polar(polar(wr, reachTo, 0.088), reachTo - 90, 0.036);
  const neck = polar(shoulder, 90 - k.lean * 0.7, 0.2), nose = polar(neck, -k.look, 0.1);
  for (const [n, z] of [['left', -1], ['right', 1]] as const) {
    const l = n === 'left';
    put(l ? J.leftShoulder : J.rightShoulder, shoulder, z * 0.2);
    put(l ? J.leftElbow : J.rightElbow, el, z * 0.25); put(l ? J.leftWrist : J.rightWrist, wr, z * 0.24); put(l ? J.leftIndex : J.rightIndex, ix, z * 0.235); put(l ? LEFT_PINKY : RIGHT_PINKY, little, z * 0.235);
    put(l ? J.leftHip : J.rightHip, hip, z * 0.095); put(l ? J.leftKnee : J.rightKnee, kn, z * 0.115); put(l ? J.leftAnkle : J.rightAnkle, ankle, z * 0.105);
    put(l ? J.leftHeel : J.rightHeel, polar(k.toe, 180 + pitch, 0.25), z * 0.1); put(l ? J.leftFoot : J.rightFoot, k.toe, z * 0.125);
    put(l ? J.leftEar : J.rightEar, neck, z * 0.075);
  }
  put(J.nose, nose, 0);
  const heelY = k.toe[1] + 0.25 * Math.sin(k.heel * RAD);
  return { t: t * 1000, joints, footHeight: Math.max(0, Math.min(k.toe[1], heelY)) };
}

interface Jump { keys: Key[]; takeoff: number; land: number; end: number }

/** Between take-off and landing the hips follow a real throw, so height and time in the air agree with gravity. */
function at(j: Jump, t: number): PoseFrame {
  const get = (f: (k: Key) => number) => mix(j.keys, t, f);
  const hip: P = [get((k) => k.hip[0]), get((k) => k.hip[1])];
  if (t > j.takeoff && t < j.land) {
    const a = j.keys.find((k) => k.t === j.takeoff)!, b = j.keys.find((k) => k.t === j.land)!, T = j.land - j.takeoff, u = t - j.takeoff;
    hip[0] = a.hip[0] + ((b.hip[0] - a.hip[0]) * u) / T;
    hip[1] = a.hip[1] + ((b.hip[1] - a.hip[1]) / T + (G * T) / 2) * u - (G * u * u) / 2;
  }
  return toFrame(t, { hip, lean: get((k) => k.lean), arm: get((k) => k.arm), elbow: get((k) => k.elbow), toe: [get((k) => k.toe[0]), get((k) => k.toe[1])], heel: get((k) => k.heel), look: get((k) => k.look) });
}

const BROAD: Jump = {
  takeoff: 1.32, land: 1.82, end: 3.1,
  keys: [
    { t: 0, hip: [-0.19, 0.895], lean: 3, arm: -88, elbow: 14, toe: [0, 0], heel: 0, look: 6 },
    { t: 0.5, hip: [-0.13, 0.915], lean: 2, arm: 82, elbow: 16, toe: [0, 0], heel: 9, look: -4 },
    { t: 1.0, hip: [-0.3, 0.6], lean: 52, arm: -172, elbow: 16, toe: [0, 0], heel: 5, look: 12 },
    { t: 1.16, hip: [-0.08, 0.68], lean: 48, arm: -112, elbow: 26, toe: [0, 0], heel: 22, look: 2 },
    { t: 1.32, hip: [0.38, 0.86], lean: 33, arm: 38, elbow: 24, toe: [0.03, 0.01], heel: 58, look: -8 },
    { t: 1.44, hip: [0.7, 1.0], lean: 20, arm: 86, elbow: 16, toe: [0.42, 0.2], heel: 62, look: 0 },
    { t: 1.58, hip: [1.1, 1.0], lean: 22, arm: 70, elbow: 14, toe: [1.32, 0.42], heel: 26, look: 8 },
    { t: 1.7, hip: [1.45, 0.9], lean: 36, arm: 26, elbow: 12, toe: [2.0, 0.33], heel: -10, look: 14 },
    { t: 1.82, hip: [1.72, 0.7], lean: 46, arm: -14, elbow: 14, toe: [2.36, 0.09], heel: -20, look: 14 },
    { t: 2.0, hip: [1.98, 0.42], lean: 50, arm: -58, elbow: 24, toe: [2.33, 0], heel: 0, look: 6 },
    { t: 2.16, hip: [2.1, 0.42], lean: 47, arm: -30, elbow: 26, toe: [2.33, 0], heel: 4, look: 2 },
    { t: 2.75, hip: [2.15, 0.88], lean: 6, arm: -84, elbow: 14, toe: [2.33, 0], heel: 0, look: 4 },
    { t: 3.1, hip: [2.14, 0.895], lean: 3, arm: -88, elbow: 14, toe: [2.33, 0], heel: 0, look: 6 },
  ],
};

const HIGH: Jump = {
  takeoff: 1.12, land: 1.72, end: 2.95,
  keys: [
    { t: 0, hip: [-0.19, 0.895], lean: 3, arm: -88, elbow: 14, toe: [0, 0], heel: 0, look: 4 },
    { t: 0.35, hip: [-0.17, 0.9], lean: 4, arm: -50, elbow: 18, toe: [0, 0], heel: 1, look: 2 },
    { t: 0.8, hip: [-0.36, 0.56], lean: 42, arm: -158, elbow: 18, toe: [0, 0], heel: 0, look: 4 },
    { t: 0.96, hip: [-0.24, 0.72], lean: 30, arm: -80, elbow: 32, toe: [0, 0], heel: 10, look: -10 },
    { t: 1.12, hip: [-0.13, 1.03], lean: 5, arm: 74, elbow: 18, toe: [0, 0.005], heel: 58, look: -22 },
    { t: 1.28, hip: [-0.12, 1.3], lean: 1, arm: 92, elbow: 5, toe: [0, 0.31], heel: 66, look: -28 },
    { t: 1.42, hip: [-0.12, 1.42], lean: -2, arm: 93, elbow: 3, toe: [-0.02, 0.43], heel: 64, look: -26 },
    { t: 1.58, hip: [-0.12, 1.25], lean: 6, arm: 70, elbow: 10, toe: [0.02, 0.29], heel: 46, look: 0 },
    { t: 1.72, hip: [-0.15, 0.94], lean: 14, arm: 30, elbow: 18, toe: [0, 0.005], heel: 34, look: 12 },
    { t: 1.94, hip: [-0.32, 0.6], lean: 38, arm: -28, elbow: 26, toe: [0, 0], heel: 3, look: 8 },
    { t: 2.08, hip: [-0.32, 0.6], lean: 37, arm: -34, elbow: 26, toe: [0, 0], heel: 1, look: 6 },
    { t: 2.6, hip: [-0.19, 0.885], lean: 5, arm: -84, elbow: 14, toe: [0, 0], heel: 0, look: 4 },
    { t: 2.95, hip: [-0.19, 0.895], lean: 3, arm: -88, elbow: 14, toe: [0, 0], heel: 0, look: 4 },
  ],
};

function squat(down: number, t: number) {
  const lerp = (a: number, b: number) => a + (b - a) * down;
  return toFrame(t, { hip: [lerp(-0.19, -0.42), lerp(0.895, 0.58)], lean: lerp(3, 40), arm: lerp(-86, 4), elbow: lerp(14, 6), toe: [0, 0], heel: 0, look: lerp(5, 2) });
}

function pushup(down: number, t: number): PoseFrame {
  const f = toFrame(t, { hip: [0, 0.9], lean: 0, arm: 0, elbow: 0, toe: [0, 0], heel: 0, look: 0 }), j = f.joints;
  const put = (l: number, r: number, [x, y]: P, z: number) => { for (const [i, s] of [[l, -1], [r, 1]]) { j[i * 3] = x; j[i * 3 + 1] = y; j[i * 3 + 2] = z * s; } };
  // A straight plank pivots at the ankles. Put the palms below the
  // shoulders at the top and keep them there for the entire descent.
  const toe: P = [-0.98, 0.02], ankle: P = [-1.01, 0.2], L = THIGH + SHIN + TRUNK;
  const top = 0.549, low = 0.385, y = top + (low - top) * down;
  const run = (h: number) => Math.sqrt(L * L - (h - ankle[1]) ** 2);
  const wrist: P = [ankle[0] + run(top), 0.05];
  const line = (r: number): P => [ankle[0] + run(y) * r / L, ankle[1] + (y - ankle[1]) * r / L];
  const shoulder = line(L);
  // Solve the elbow on the circle between the shoulder and wrist.
  // Project the back/out direction onto that circle so neither bone stretches.
  const dx = wrist[0] - shoulder[0], dy = wrist[1] - shoulder[1], dz = 0.05;
  const d = Math.hypot(dx, dy, dz), along = (UPPER ** 2 - FORE ** 2 + d * d) / (2 * d);
  const projection = (-0.8 * dx + 0.6 * dz) / (d * d);
  const px = -0.8 - projection * dx, py = -projection * dy, pz = 0.6 - projection * dz;
  const r = Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2)) / Math.hypot(px, py, pz);
  put(J.leftShoulder, J.rightShoulder, shoulder, 0.2);
  put(J.leftElbow, J.rightElbow, [shoulder[0] + dx * along / d + px * r, shoulder[1] + dy * along / d + py * r], 0.2 + dz * along / d + pz * r);
  put(J.leftWrist, J.rightWrist, wrist, 0.25); put(J.leftIndex, J.rightIndex, [wrist[0] + 0.1, 0.045], 0.225); put(LEFT_PINKY, RIGHT_PINKY, [wrist[0] + 0.08, 0.045], 0.295);
  put(J.leftHip, J.rightHip, line(SHIN + THIGH), 0.095); put(J.leftKnee, J.rightKnee, line(SHIN), 0.1); put(J.leftAnkle, J.rightAnkle, ankle, 0.1);
  put(J.leftHeel, J.rightHeel, [toe[0] - 0.09, 0.25], 0.1); put(J.leftFoot, J.rightFoot, toe, 0.1);
  const ear = line(L + 0.2);
  put(J.leftEar, J.rightEar, ear, 0.075);
  j[J.nose * 3] = ear[0] + (y - ankle[1]) / L * 0.12;
  j[J.nose * 3 + 1] = ear[1] - run(y) / L * 0.12; j[J.nose * 3 + 2] = 0;
  f.footHeight = 0;
  return f;
}

const ease = (u: number) => u * u * (3 - 2 * u);

/** How long one repetition takes, in milliseconds. */
const LENGTH: Record<Exercise, number> = { broadjump: 3700, highjump: 3500, squat: 2700, pushup: 2300, dink: 1500, punch: 1500 };

/** One movement, over and over. t is in milliseconds. */
export function move(exercise: Exercise, t: number): PoseFrame {
  const s = (t % LENGTH[exercise]) / 1000;
  if (exercise === 'broadjump') return at(BROAD, Math.min(s, BROAD.end));
  if (exercise === 'highjump') return at(HIGH, Math.min(s, HIGH.end));
  // The paddle and the gloves have their own movements. Here he only stands.
  if (isHit(exercise)) return squat(0, t / 1000);
  const u = s / (LENGTH[exercise] / 1000), down = u < 0.45 ? ease(u / 0.45) : u < 0.52 ? 1 : u < 0.86 ? 1 - ease((u - 0.52) / 0.34) : 0;
  return exercise === 'squat' ? squat(down, t / 1000) : pushup(down, t / 1000);
}

/** A made-up jump in the shape of a real measured one, for trying the replay without a person. */
export function madeUpJump(exercise: 'broadjump' | 'highjump', rep: Rep): JumpClip {
  const j = exercise === 'broadjump' ? BROAD : HIGH, frames: PoseFrame[] = [];
  for (let t = 0; t <= j.end; t += 1 / 120) frames.push(at(j, t));
  const from = j.keys.find((k) => k.t === j.takeoff)!.hip[1], to = j.keys.find((k) => k.t === j.land)!.hip[1], T = j.land - j.takeoff;
  const top = j.takeoff + T / 2 + (to - from) / T / G;
  return { exercise, rep, frames, takeoff: j.takeoff * 1000, top: top * 1000, land: j.land * 1000, heightError: null, video: null };
}
