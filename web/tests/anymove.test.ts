import { describe, expect, it } from 'vitest';
import { AnyWatcher, type AnyMove, nameMove } from '../src/anymove';
import { J, type PoseFrame } from '../src/types';

/** A made-up player, 1.7 m tall, four metres from the camera. Angles in degrees. */
interface Limb { raise: number; out: number; bend: number }
interface Pose { x: number; z: number; /** Turned to his left. */ yaw: number; /** How far the hips are above where they left the floor, while they fall freely. */ lift: number; lean: number; legL: Limb; legR: Limb; armL: Limb; armR: Limb }
type Part = Partial<{ [K in keyof Pose]: Pose[K] extends Limb ? Partial<Limb> : Pose[K] }>;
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
function play(keys: [number, Part][], fps = 30, seed = 7, more: (t: number, p: Pose) => void = () => {}): PoseFrame[] {
  let s = seed * 7919 + 1;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647, noise = () => (next() + next() + next() - 1.5) * 0.016;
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
const air = (at: number, long: number) => (t: number, p: Pose) => { if (t > at && t < at + long + 0.25) p.lift = (9.81 / 2) * (t - at) * (at + long - t); };
const watch = (frames: PoseFrame[], tall: number | null = 170) => { const w = new AnyWatcher(); w.heightCm = tall; const out: (AnyMove & { late: number })[] = []; for (const f of frames) for (const m of w.push(f)) out.push({ ...m, late: f.t - m.end }); return out; };
const names = (m: AnyMove[]) => m.map((x) => (x.side ? `${x.name} ${x.side}` : x.name));

const SQUAT = { legL: { raise: 65, bend: 125 }, legR: { raise: 65, bend: 125 }, lean: 25 }, UP = { legL: { raise: 0, out: 3, bend: 0 }, legR: { raise: 0, out: 3, bend: 0 }, lean: 0 }, DIP = { legL: { raise: 45, bend: 85 }, legR: { raise: 45, bend: 85 }, lean: 25 };
const kickKeys = (leg: 'legL' | 'legR', at: number): [number, Part][] => [[at, {}], [at + 0.25, { [leg]: { raise: 80, bend: 100 } }], [at + 0.4, { [leg]: { raise: 88, bend: 5 }, lean: -12 }], [at + 0.6, { [leg]: { raise: 70, bend: 80 } }], [at + 0.85, UP]];
const MOVES: Record<string, () => PoseFrame[]> = {
  'turn left': () => play([[1, {}], [1.7, { yaw: 90 }], [3, {}]]),
  'turn right': () => play([[1, {}], [1.8, { yaw: -180 }], [3, {}]]),
  'kick right': () => play([...kickKeys('legR', 1), [3, {}]]),
  'kick left': () => play([[0, { yaw: 70 }], ...kickKeys('legL', 1), [3, {}]]),
  'spin kick right': () => play([[1, {}], [1.45, { yaw: 180, legR: { raise: 50, bend: 90 } }], [1.65, { yaw: 270, legR: { raise: 0, out: 80, bend: 5 } }], [1.9, { yaw: 350, legR: { out: 40 } }], [2.1, { yaw: 360, ...UP }], [3.2, {}]]),
  'flying kick right': () => play([[1, {}], [1.35, DIP], [1.55, UP], [1.8, { legR: { raise: 98, bend: 5 }, legL: { raise: 50, bend: 110 } }], [2.03, { legR: { raise: 20, bend: 20 }, legL: { raise: 10, bend: 20 } }], [2.3, DIP], [2.6, UP], [3.8, {}]], 30, 7, air(1.55, 0.48)),
  'flying kick left': () => play([[0, { yaw: -80 }], [1, {}], [1.35, DIP], [1.55, UP], [1.75, { x: -0.5, legL: { raise: 0, out: 85, bend: 0 }, legR: { raise: 60, bend: 110 } }], [2.03, { x: -1, ...UP }], [2.3, DIP], [2.6, UP], [3.8, {}]], 30, 7, air(1.55, 0.48)),
  jump: () => play([[1, {}], [1.4, DIP], [1.6, UP], [2.1, {}], [2.3, DIP], [2.6, UP], [3.8, {}]], 30, 7, air(1.6, 0.5)),
  squat: () => play([[1, {}], [1.9, SQUAT], [2.8, UP], [4, {}]]),
  'lunge right': () => play([[1, {}], [1.7, { legR: { raise: 70, bend: 80 }, legL: { raise: -25, bend: 65 } }], [2.2, {}], [2.9, UP], [4, {}]]),
  'punch left': () => play([[0, { armL: { raise: 20, bend: 130 }, armR: { raise: 20, bend: 130 } }], [1, {}], [1.16, { armL: { raise: 88, bend: 5 } }], [1.4, { armL: { raise: 20, bend: 130 } }], [2.5, {}]]),
  'wave right': () => play([[1, {}], [1.5, { armR: { raise: 0, out: 95, bend: 0 } }], ...[1, 2, 3, 4, 5, 6].map((n): [number, Part] => [1.5 + n * 0.25, { armR: { raise: 0, out: n % 2 ? 165 : 125, bend: 0 } }]), [3.4, { armR: { raise: 5, out: 8, bend: 12 } }], [4.4, {}]]),
};
const walk = (t0: number, t1: number, from: number, to: number) => (t: number, p: Pose) => {
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), on = u > 0 && u < 1 ? 1 : 0, a = Math.sin(t * 6) * on;
  p.x = from + (to - from) * u; p.legL = { raise: 22 * a, out: 3, bend: Math.max(0, -a) * 40 + 5 * on }; p.legR = { raise: -22 * a, out: 3, bend: Math.max(0, a) * 40 + 5 * on }; p.armL.raise = -20 * a; p.armR.raise = 20 * a;
};

describe('do anything', () => {
  it.each(Object.keys(MOVES))('names one %s, once', (name) => { expect(names(watch(MOVES[name]()))).toEqual([name]); });

  it('knows the name of a jump or a kick at once, and does not change it', () => {
    for (const [name, ended] of [['jump', 2.1], ['flying kick right', 2.05], ['flying kick left', 2.05], ['kick right', 1.85], ['kick left', 1.85]] as const) {
      const w = new AnyWatcher(); let first: { t: number; name: string } | null = null, said = '';
      for (const f of MOVES[name]()) { const got = w.push(f); if (w.early && !first) first = { t: f.t, name: names([w.early as AnyMove])[0] }; if (got.length) said = names(got)[0]; }
      expect([name, first?.name, said]).toEqual([name, name, name]); expect(first!.t - 1000 - ended * 1000).toBeLessThan(150);
    }
  });

  it('names them at other frame rates and with other trembling', () => {
    const wrong: string[] = [];
    for (const [name, make] of Object.entries(MOVES)) for (const drop of [2, 3]) { const got = names(watch(make().filter((_, i) => i % drop !== 1 || drop === 3))); if (got.join() !== name) wrong.push(`${name} with every ${drop}: ${got.join()}`); }
    expect(wrong).toEqual([]);
  });

  it('measures a turn, also all the way round', () => {
    const [quarter] = watch(MOVES['turn left']()), [half] = watch(MOVES['turn right']()), whole = watch(play([[1, {}], [2.4, { yaw: 360 }], [3.6, {}]]));
    expect(quarter.measured.turn?.value.to).toBe('left'); expect(Math.abs(quarter.measured.turn!.value.degrees - 90)).toBeLessThanOrEqual(5);
    expect(half.measured.turn?.value.to).toBe('right'); expect(Math.abs(half.measured.turn!.value.degrees - 180)).toBeLessThanOrEqual(10);
    expect(names(whole)).toEqual(['turn left']); expect(Math.abs(whole[0].measured.turn!.value.degrees - 360)).toBeLessThanOrEqual(10);
  });

  it('is not fooled when the tracker takes left for right while it sees the back', () => {
    const swapped = play([[1, {}], [2.4, { yaw: 360 }], [3.6, {}]]).map((f, i) => {
      const yaw = Math.atan2(-(f.joints[33 + 2] - f.joints[36 + 2]), f.joints[33] - f.joints[36]) * (180 / Math.PI);
      if (Math.abs(yaw) < 130 || i % 9 > 3) return f;
      const g = { ...f, joints: [...f.joints], picture: [...f.picture!] };
      for (let j = 11; j < 33; j += 2) for (const a of [g.joints, g.picture]) for (let k = 0; k < 3; k++) [a[j * 3 + k], a[j * 3 + 3 + k]] = [a[j * 3 + 3 + k], a[j * 3 + k]];
      return g;
    });
    const [m] = watch(swapped);
    expect(m.name).toBe('turn'); expect(Math.abs(m.measured.turn!.value.degrees - 360)).toBeLessThanOrEqual(15);
  });

  it('measures the air of a jump and a flying kick, and how high the foot was', () => {
    const [j] = watch(MOVES.jump()), [k] = watch(MOVES['flying kick right']());
    expect(j.measured.airMs!.value).toBeGreaterThan(440); expect(j.measured.airMs!.value).toBeLessThan(580); expect(j.measured.highestFoot?.value.level).toBe('floor');
    expect(k.measured.airMs).not.toBeNull(); expect(k.measured.highestFoot?.value).toMatchObject({ side: 'right' }); expect(['hip', 'shoulder', 'head']).toContain(k.measured.highestFoot!.value.level);
  });

  it('says nothing about someone who stands still for 20 seconds', () => {
    expect(watch(play([[20, {}]]))).toEqual([]);
    expect(watch(play([[20, {}]], 30, 3, (t, p) => { p.lean = 2 * Math.sin(t * 1.3); p.x = 0.02 * Math.sin(t * 0.9); p.armL.raise = 5 + 5 * Math.sin(t); }))).toEqual([]);
  });

  it('calls walking through the picture steps, with the way it went', () => {
    const got = watch(play([[0, { yaw: 90 }], [5, {}]], 30, 7, walk(1, 3.6, -1.3, 1.3)));
    expect(names(got)).toEqual(['step']); expect(Math.abs(got[0].measured.travelCm!.value - 260)).toBeLessThanOrEqual(30);
  });

  it('cuts two that follow at once into two', () => {
    const two = play([[1, {}], [1.9, SQUAT], [2.7, UP], ...kickKeys('legR', 2.95), [5, {}]]);
    expect(names(watch(two))).toEqual(['squat', 'kick right']);
    const kicks = play([...kickKeys('legR', 1), ...kickKeys('legL', 2.1), [4, {}]]);
    expect(names(watch(kicks))).toEqual(['kick right', 'kick left']);
  });

  it('waits for the end of a squat that is held', () => {
    expect(names(watch(play([[1, {}], [1.9, SQUAT], [2.9, {}], [3.8, UP], [5, {}]])))).toEqual(['squat']);
  });

  it('gives no centimetres without a height, and nothing for joints that were not seen', () => {
    const [j] = watch(MOVES['kick right'](), null);
    expect(j.measured.travelCm).toBeNull(); expect(j.measured.fastestFoot).toBeNull(); expect(j.measured.highestFoot?.from).toMatch(/ankle/);
    const hidden = MOVES.squat().map((f) => { const p = [...f.picture!]; for (const i of [J.leftWrist, J.rightWrist]) p[i * 3 + 2] = 0.1; return { ...f, picture: p }; });
    const [s] = watch(hidden);
    expect(s.name).toBe('squat'); expect(s.measured.highestHand).toBeNull(); expect(s.measured.handsOnFloorMs).toBeNull();
  });

  it('names nothing when only half of the body is in the picture, or nobody', () => {
    const near = MOVES.squat().map((f) => ({ ...f, picture: f.picture!.map((v, i) => (i % 3 === 1 ? v * 1.9 : v)) }));
    expect(watch(near)).toEqual([]);
    const w = new AnyWatcher(); expect(w.push(null, 1000)).toEqual([]); expect(w.state).toBe('nobody');
  });

  it('never makes a movement longer than six seconds, and is quick', () => {
    const w = new AnyWatcher(), all = play([[30, {}]], 30, 7, (t, p) => { p.armR.out = 60 + 40 * Math.sin(t * 5); p.armL.raise = 60 * Math.sin(t * 4); });
    let most = 0;
    for (const f of all) for (const m of w.push(f)) most = Math.max(most, m.end - m.start);
    expect(most).toBeGreaterThan(1000); expect(most).toBeLessThanOrEqual(6100);
    const piece = MOVES['flying kick right'](), t0 = performance.now();
    for (let i = 0; i < 20; i++) nameMove(piece, 170);
    expect((performance.now() - t0) / 20).toBeLessThan(60);
  });
});
