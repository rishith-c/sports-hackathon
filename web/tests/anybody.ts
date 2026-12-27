import { J, type PoseFrame } from '../src/types';

/** A made-up player, 1.7 m tall, four metres from the camera. Angles in degrees. */
interface Limb { raise: number; out: number; bend: number }
export interface Pose { x: number; z: number; /** Turned to his left. */ yaw: number; /** How far the hips are above where they left the floor, while they fall freely. */ lift: number; lean: number; legL: Limb; legR: Limb; armL: Limb; armR: Limb }
export type Part = Partial<{ [K in keyof Pose]: Pose[K] extends Limb ? Partial<Limb> : Pose[K] }>;
const rest = (): Pose => ({ x: 0, z: 0, yaw: 0, lift: -1, lean: 0, legL: { raise: 0, out: 3, bend: 0 }, legR: { raise: 0, out: 3, bend: 0 }, armL: { raise: 5, out: 8, bend: 12 }, armR: { raise: 5, out: 8, bend: 12 } });
const sin = (d: number) => Math.sin((d * Math.PI) / 180), cos = (d: number) => Math.cos((d * Math.PI) / 180);
/** Left, up, forward. */
type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

function body(p: Pose, t: number, noise: () => number, far = 4): PoseFrame {
  const at = new Map<number, V>(), hip: V = [0, 0, 0], up: V = [0, cos(p.lean), sin(p.lean)], chest = add(hip, up, 0.48);
  const limb = (from: V, side: number, l: Limb, a: number, b: number, back: 1 | -1): [V, V] => {
    const way = (r: number): V => [side * sin(l.out), -cos(l.out) * cos(r), cos(l.out) * sin(r)], mid = add(from, way(l.raise), a);
    return [mid, add(mid, way(l.raise - back * l.bend), b)];
  };
  for (const [side, leg, arm, s, e, w, h, k, a, heel, toe, index, ear] of [[1, p.legL, p.armL, 11, 13, 15, 23, 25, 27, 29, 31, 19, 7], [-1, p.legR, p.armR, 12, 14, 16, 24, 26, 28, 30, 32, 20, 8]] as [number, Limb, Limb, ...number[]][]) {
    const H: V = [side * 0.11, 0, 0], S = add(chest, [side * 0.18, 0, 0]), [K, A] = limb(H, side, leg, 0.42, 0.42, 1), [E, W] = limb(S, side, arm, 0.29, 0.25, -1);
    at.set(h, H).set(s, S).set(k, K).set(a, A).set(e, E).set(w, W).set(index, add(W, [0, -0.05, 0])).set(heel, add(A, [0, -0.06, -0.04])).set(toe, add(A, [0, -0.07, 0.16])).set(ear, add(chest, [side * 0.08, 0.22, 0]));
  }
  at.set(J.nose, add(chest, [0, 0.2, 0.12]));
  // In the air the hips fall freely and the feet hang from them. On the floor the lowest point is at zero.
  const low = Math.min(...[...at.values()].map((v) => v[1])), up0 = Math.max(0, 0.91 + p.lift + low), joints = new Array<number>(99).fill(0), picture = new Array<number>(99).fill(0);
  for (let i = 0; i < 33; i++) {
    const [l, u, f] = at.get(i) ?? at.get(J.nose)!, x = l * cos(p.yaw) + f * sin(p.yaw), z = -l * sin(p.yaw) + f * cos(p.yaw), y = u - low + up0, away = far - p.z - z;
    joints.splice(i * 3, 3, p.x + x + noise(), y + noise(), z + noise());
    picture.splice(i * 3, 3, 8 / 9 + (1.3 * (p.x + x)) / away + noise() / away, 0.55 - (1.3 * (y - 0.95)) / away + noise() / away, 1);
  }
  return { t, joints, footHeight: up0 < 0.03 ? 0 : up0, picture };
}

/** Plays key poses, in seconds, eased from one to the next, with a tracker that trembles by about a centimetre. */
/** How the made-up tracker works: pictures a second, which trembling, and how much of it. 1 is about a centimetre. */
export const tracker = { fps: 30, seed: 7, trembles: 1 };
export function play(keys: [number, Part][], fps = tracker.fps, seed = tracker.seed, more: (t: number, p: Pose) => void = () => {}): PoseFrame[] {
  let s = seed * 7919 + 1;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647, noise = () => (next() + next() + next() - 1.5) * 0.016 * tracker.trembles;
  const full: [number, Pose][] = [];
  for (const [t, part] of keys) {
    const p = structuredClone(full.at(-1)?.[1] ?? rest());
    for (const [k, v] of Object.entries(part)) if (typeof v === 'number') (p as unknown as Record<string, number>)[k] = v; else Object.assign(p[k as 'legL'], v);
    full.push([t, p]);
  }
  const frames: PoseFrame[] = [], end = full.at(-1)![0];
  for (let t = 0; t < end; t += 1 / fps) {
    const i = Math.max(0, full.filter(([x]) => x <= t).length - 1), [a, p] = full[i], [b, q] = full[Math.min(full.length - 1, i + 1)], u0 = b > a ? Math.max(0, (t - a) / (b - a)) : 0, u = u0 * u0 * (3 - 2 * u0), m = (x: number, y: number) => x + (y - x) * u;
    const now = Object.fromEntries(Object.entries(p).map(([k, v]) => { const w = q[k as 'legL']; return [k, typeof v === 'number' ? m(v, w as unknown as number) : Object.fromEntries(Object.entries(v as Limb).map(([c, n]) => [c, m(n, w[c as 'out'])]))]; })) as unknown as Pose;
    more(t, now);
    frames.push(body(now, 1000 + t * 1000, noise));
  }
  return frames;
}
/** Free fall from `at`. With straight legs it lasts `long` seconds. */
export const air = (at: number, long: number) => (t: number, p: Pose) => { if (t > at && t < at + long + 0.25) p.lift = (9.81 / 2) * (t - at) * (at + long - t); };
export const SQUAT = { legL: { raise: 65, bend: 125 }, legR: { raise: 65, bend: 125 }, lean: 25 }, UP = { legL: { raise: 0, out: 3, bend: 0 }, legR: { raise: 0, out: 3, bend: 0 }, lean: 0 }, DIP = { legL: { raise: 45, bend: 85 }, legR: { raise: 45, bend: 85 }, lean: 25 };
export const kickKeys = (leg: 'legL' | 'legR', at: number): [number, Part][] => [[at, {}], [at + 0.25, { [leg]: { raise: 80, bend: 100 } }], [at + 0.4, { [leg]: { raise: 88, bend: 5 }, lean: -12 }], [at + 0.6, { [leg]: { raise: 70, bend: 80 } }], [at + 0.85, UP]];
export const MOVES: Record<string, () => PoseFrame[]> = {
  'turn left': () => play([[1, {}], [1.7, { yaw: 90 }], [3, {}]]),
  'turn right': () => play([[1, {}], [1.8, { yaw: -180 }], [3, {}]]),
  'kick right': () => play([...kickKeys('legR', 1), [3, {}]]),
  'kick left': () => play([[0, { yaw: 70 }], ...kickKeys('legL', 1), [3, {}]]),
  'spin kick right': () => play([[1, {}], [1.45, { yaw: 180, legR: { raise: 50, bend: 90 } }], [1.65, { yaw: 270, legR: { raise: 0, out: 80, bend: 5 } }], [1.9, { yaw: 350, legR: { out: 40 } }], [2.1, { yaw: 360, ...UP }], [3.2, {}]]),
  'flying kick right': () => play([[1, {}], [1.35, DIP], [1.55, UP], [1.8, { legR: { raise: 98, bend: 5 }, legL: { raise: 50, bend: 110 } }], [2.03, { legR: { raise: 20, bend: 20 }, legL: { raise: 10, bend: 20 } }], [2.3, DIP], [2.6, UP], [3.8, {}]], undefined, undefined, air(1.55, 0.48)),
  'flying kick left': () => play([[0, { yaw: -80 }], [1, {}], [1.35, DIP], [1.55, UP], [1.75, { x: -0.5, legL: { raise: 0, out: 85, bend: 0 }, legR: { raise: 60, bend: 110 } }], [2.03, { x: -1, ...UP }], [2.3, DIP], [2.6, UP], [3.8, {}]], undefined, undefined, air(1.55, 0.48)),
  jump: () => play([[1, {}], [1.4, DIP], [1.6, UP], [2.1, {}], [2.3, DIP], [2.6, UP], [3.8, {}]], undefined, undefined, air(1.6, 0.5)),
  squat: () => play([[1, {}], [1.9, SQUAT], [2.8, UP], [4, {}]]),
  'lunge right': () => play([[1, {}], [1.7, { legR: { raise: 70, bend: 80 }, legL: { raise: -25, bend: 65 } }], [2.2, {}], [2.9, UP], [4, {}]]),
  'punch left': () => play([[0, { armL: { raise: 20, bend: 130 }, armR: { raise: 20, bend: 130 } }], [1, {}], [1.16, { armL: { raise: 88, bend: 5 } }], [1.4, { armL: { raise: 20, bend: 130 } }], [2.5, {}]]),
  'wave right': () => play([[1, {}], [1.5, { armR: { raise: 0, out: 95, bend: 0 } }], ...[1, 2, 3, 4, 5, 6].map((n): [number, Part] => [1.5 + n * 0.25, { armR: { raise: 0, out: n % 2 ? 165 : 125, bend: 0 } }]), [3.4, { armR: { raise: 5, out: 8, bend: 12 } }], [4.4, {}]]),
};
export const walk = (t0: number, t1: number, from: number, to: number) => (t: number, p: Pose) => {
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), on = u > 0 && u < 1 ? 1 : 0, a = Math.sin(t * 6) * on;
  p.x = from + (to - from) * u; p.legL = { raise: 22 * a, out: 3, bend: Math.max(0, -a) * 40 + 5 * on }; p.legR = { raise: -22 * a, out: 3, bend: Math.max(0, a) * 40 + 5 * on }; p.armL.raise = -20 * a; p.armR.raise = 20 * a;
};
