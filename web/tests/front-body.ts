import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { FloorTracker } from '../src/pose';
import { J, type PoseFrame } from '../src/types';
import { dice } from './flow-noise';

/** One push-up or something else: how far each shoulder has come down (1 is with the upper arm level), and what the rest does. Metres and degrees. */
export interface Now { left: number; right: number; nod?: number; lift?: number; scratch?: number; sag?: number; lean?: number }
export interface Scene {
  fps?: number; seed?: number;
  /** Camera to hands, camera above the floor, and how far the screen leans back. */
  far?: number; high?: number; tilt?: number; knees?: boolean; flare?: number;
  /** Trembling of the picture, 1 is about a centimetre at the player. */
  noise?: number;
  /** Joints the tracker loses in these milliseconds. */
  lost?: { joints: number[]; from: number; to: number }[];
  /** Nobody is found while the nose is under the picture. */
  gone?: boolean;
  sitting?: boolean;
}
type V = [number, number, number];
const rad = (d: number) => (d * Math.PI) / 180, UP = 0.29, FORE = 0.26, ASPECT = 16 / 9, F = 1.2;

/** A body on its hands in front of a camera on the floor. x to its left, y up, z away from the camera. */
function body(now: Now, s: Required<Pick<Scene, 'far' | 'knees' | 'flare' | 'sitting'>>): V[] {
  const p: V[] = Array.from({ length: 33 }, () => [0, 0, 0] as V), set = (i: number, v: V) => { p[i] = v; }, sh: V[] = [];
  if (s.sitting) {
    // At a desk: the laptop on the table, forearms on the keys. `lean` brings the chest to the screen.
    const a = rad(8 + (now.lean ?? 0)), hip: V = [0, -0.22, s.far + 0.35];
    for (const k of [0, 1]) {
      const side = k ? -1 : 1, S: V = [side * 0.18, hip[1] + 0.52 * Math.cos(a), hip[2] - 0.52 * Math.sin(a)];
      set(J.leftShoulder + k, S); set(J.leftHip + k, [side * 0.11, hip[1], hip[2]]);
      const up = now.scratch && !k ? now.scratch : 0, E: V = [S[0] + side * 0.05, S[1] - 0.27 + 0.35 * up, S[2] - 0.08];
      set(J.leftElbow + k, E); set(J.leftWrist + k, [E[0] - side * 0.06, E[1] + 0.02 + 0.2 * up, E[2] - 0.24 * (1 - up)]);
      set(J.leftKnee + k, [side * 0.12, hip[1], hip[2] - 0.42]); set(J.leftAnkle + k, [side * 0.12, hip[1] - 0.42, hip[2] - 0.42]);
      sh.push(S);
    }
  } else {
    // The upper arm turns from hanging down to level, out to the side by `flare` and the rest to the back. The forearm stays upright.
    [now.left, now.right].forEach((d, k) => {
      const side = k ? -1 : 1, a = Math.acos(Math.max(-0.3, 1 - d)), flat = UP * Math.sin(a), wide = 0.18 + 0.6 * UP * Math.sin(rad(s.flare)), out = 0.2 + flat * Math.sin(rad(s.flare));
      const wrist: V = [side * wide, 0.04 + (now.lift ?? 0), s.far], elbow: V = [side * out, wrist[1] + Math.sqrt(FORE ** 2 - (wide - out) ** 2), s.far], S: V = [side * 0.18, elbow[1] + UP * Math.cos(a), s.far - flat * Math.cos(rad(s.flare))];
      set(J.leftWrist + k, wrist); set(J.leftElbow + k, elbow); sh.push(S);
    });
    sh.forEach((S, k) => set(J.leftShoulder + k, S));
    const h = (sh[0][1] + sh[1][1]) / 2, z = (sh[0][2] + sh[1][2]) / 2, end = s.knees ? 0.95 : 1.38, slope = Math.asin(Math.min(0.9, (h - 0.06) / end)), hipAt = 0.5;
    for (const k of [0, 1]) {
      const side = k ? -1 : 1, along = (d: number, below = 0): V => [side * 0.1, h - d * Math.sin(slope) - below, z + d * Math.cos(slope)];
      set(J.leftHip + k, along(hipAt, now.sag ?? 0)); set(J.leftKnee + k, along(0.94)); set(J.leftAnkle + k, s.knees ? [side * 0.1, 0.3, z + 1.1] : along(1.36));
    }
    if (now.scratch) { set(J.leftWrist, [0.12, sh[0][1] + 0.15, z - 0.05]); set(J.leftElbow, [0.42, sh[0][1] - 0.02, z]); }
  }
  const mid = sh[0].map((v, c) => (v + sh[1][c]) / 2) as V, nod = now.nod ?? 0, ahead = s.sitting ? 0.06 : 0.16, over = s.sitting ? 0.2 : 0.1;
  set(J.nose, [0, mid[1] + over - 0.1 * nod, mid[2] - ahead - 0.03 * nod]);
  for (const k of [0, 1]) {
    set(J.leftEar + k, [(k ? -1 : 1) * 0.075, mid[1] + over + 0.03 - 0.07 * nod, mid[2] - ahead + 0.08]);
    for (const [i, from] of [[17, J.leftWrist], [19, J.leftWrist], [21, J.leftWrist], [29, J.leftAnkle], [31, J.leftAnkle]]) set(i + k, [p[from + k][0], p[from + k][1] - 0.03, p[from + k][2] - 0.05]);
  }
  for (const i of [1, 2, 3, 4, 5, 6, 9, 10]) p[i] = [...p[J.nose]] as V;
  return p;
}

/** What our tracker would make of it: through the real floor finder, with hidden hips and legs, and low scores outside of the picture. Null when it finds nobody. */
export function filmed(at: (ms: number) => Now, ms: number, scene: Scene = {}): { t: number; f: PoseFrame | null }[] {
  const { fps = 30, seed = 1, far = 0.8, high = 0.22, tilt = 12, noise = 1, knees = false, flare = 45, lost = [], gone = false, sitting = false } = scene;
  const d = dice(seed), floor = new FloorTracker(), out: { t: number; f: PoseFrame | null }[] = [], drift = new Array<number>(99).fill(0), c = Math.cos(rad(tilt)), n = Math.sin(rad(tilt)), keep = Math.exp(-1000 / fps / 100);
  for (let t = 0; t < ms; t += 1000 / fps) {
    const p = body(at(t), { far, knees, flare, sitting }), hip = p[J.leftHip].map((v, k) => (v + p[J.rightHip][k]) / 2), world: Landmark[] = [], image: NormalizedLandmark[] = [];
    for (let i = 0; i < 33; i++) {
      for (let k = 0; k < 3; k++) drift[i * 3 + k] = drift[i * 3 + k] * keep + d.normal() * 0.006 * noise * Math.sqrt(1 - keep * keep);
      const wrong = [0, 1, 2].map((k) => drift[i * 3 + k] + d.normal() * 0.006 * noise);
      const [px, py, pz] = [p[i][0] + wrong[0], p[i][1] - high + wrong[1], p[i][2]], depth = Math.max(0.12, pz * c + py * n), up = py * c - pz * n;
      // His left is at the right of a picture that is not mirrored.
      const X = 0.5 + (F * px) / depth / ASPECT, Y = 0.5 - (F * up) / depth, inside = X > 0 && X < 1 && Y > 0 && Y < 1;
      const legs = i >= J.leftKnee, hips = i === J.leftHip || i === J.rightHip, off = lost.some((l) => l.joints.includes(i) && t >= l.from && t < l.to);
      const visibility = off ? 0.1 : !inside ? 0.25 : legs ? 0.2 : hips ? 0.45 : 0.95;
      const astray = off ? 0.25 * d.normal() : 0;
      image.push({ x: X + astray / ASPECT, y: Y + astray, z: 0, visibility });
      // Depth is the worst of the three, and hidden legs are made up.
      world.push({ x: p[i][0] - hip[0] + wrong[0], y: -(p[i][1] - hip[1]) - wrong[1], z: p[i][2] - hip[2] + 3 * wrong[2], visibility });
    }
    const nobody = gone && image[J.nose].y > 1;
    out.push({ t, f: nobody ? null : floor.place(t, world, image, ASPECT) });
  }
  return out;
}

export interface One { down?: number; hold?: number; up?: number; rest?: number; left?: number; right?: number; depth?: number; /** How far it comes back up: 0 all the way. */ top?: number; /** Waits half way down, in ms. */ half?: number; sag?: number }
/** A set: `lead` ms at the top, then one repetition after the other. */
export function set(reps: One[], lead = 1500): { at: (t: number) => Now; ms: number } {
  const keys: [number, number, number, number][] = [[0, 0, 0, 0], [lead, 0, 0, 0]];
  let t = lead;
  for (const r of reps) {
    const depth = r.depth ?? 1, l = r.left ?? depth, q = r.right ?? depth, sag = r.sag ?? 0;
    if (r.half) { keys.push([t += (r.down ?? 1000) / 2, l / 2, q / 2, sag], [t += r.half, l / 2, q / 2, sag], [t += (r.down ?? 1000) / 2, l, q, sag]); } else keys.push([t += r.down ?? 1000, l, q, sag]);
    if (r.hold) keys.push([t += r.hold, l, q, sag]);
    keys.push([t += r.up ?? 800, r.top ?? 0, r.top ?? 0, 0], [t += r.rest ?? 400, r.top ?? 0, r.top ?? 0, 0]);
  }
  const at = (now: number): Now => {
    const i = Math.max(1, keys.findIndex((k) => k[0] >= now)), a = keys[i - 1], b = now > t ? keys[keys.length - 1] : keys[i], u0 = b[0] > a[0] ? Math.min(1, Math.max(0, (now - a[0]) / (b[0] - a[0]))) : 1, u = u0 * u0 * (3 - 2 * u0), m = (k: number) => a[k] + (b[k] - a[k]) * u;
    return { left: m(1), right: m(2), sag: m(3) };
  };
  return { at, ms: t + 700 };
}
