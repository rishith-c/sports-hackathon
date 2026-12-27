import { describe, expect, it } from 'vitest';
import { squatFrame } from '../src/practice';
import { settle, stance, Steady } from '../src/steady';
import { J, type PoseFrame } from '../src/types';

/** Picture heights for one metre, and where the player stands in the picture. */
const SIZE = 0.3, AT = 0.9, STEP = 1000 / 30;
let seed = 1;
const noise = () => { seed = (seed * 16807) % 2147483647; const a = seed / 2147483647; seed = (seed * 16807) % 2147483647; return Math.sqrt(-2 * Math.log(a)) * Math.cos((2 * Math.PI * seed) / 2147483647); };
/** A made-up player as the tracker reports one, with the picture that goes with it. */
function seen(joints: number[], t: number, size = SIZE, at = AT): PoseFrame {
  const picture: number[] = [];
  for (let i = 0; i < 33; i++) picture.push(at + joints[i * 3] * size, 0.8 - joints[i * 3 + 1] * size, 0.95);
  return { t, joints, footHeight: 0, picture };
}
const squat = (t: number, shake = 0) => seen(squatFrame(t).joints.map((v, i) => v + noise() * shake * (i % 3 === 2 ? 2 : 1)), t);
const point = (f: PoseFrame, i: number) => f.joints.slice(i * 3, i * 3 + 3);
const apart = (f: PoseFrame, a: number, b: number, g = f) => Math.hypot(...point(f, a).map((v, c) => v - point(g, b)[c]));
const swap = (f: PoseFrame, pairs: number[][]): PoseFrame => {
  const g = { ...f, joints: [...f.joints], picture: [...f.picture!] };
  for (const [l, r] of pairs) for (let c = 0; c < 3; c++) { g.joints[l * 3 + c] = f.joints[r * 3 + c]; g.joints[r * 3 + c] = f.joints[l * 3 + c]; g.picture[l * 3 + c] = f.picture![r * 3 + c]; g.picture[r * 3 + c] = f.picture![l * 3 + c]; }
  return g;
};
const LEGS = [[25, 26], [27, 28], [29, 30], [31, 32]];
/** Runs a film through a new Steady. `change` spoils single pictures. */
function run(n: number, make: (i: number) => PoseFrame | null) { const s = new Steady(); return Array.from({ length: n }, (_, i) => s.push(make(i), 1000 + i * STEP)); }

describe('steady', () => {
  it('follows bent knees: every joint within 4 cm of the made-up player through two squats', () => {
    const out = run(200, (i) => squat(1000 + i * STEP, 0.006));
    let worst = 0;
    out.forEach((f, i) => { if (i > 25) for (const j of [J.leftHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle]) worst = Math.max(worst, apart(f!, j, j, squat(1000 + i * STEP))); });
    expect(worst).toBeLessThan(0.04);
  });

  it('keeps the bones as long as they are while the tracker stretches them', () => {
    const lengths = (fs: (PoseFrame | null)[]) => { const l = fs.slice(30).map((f) => apart(f!, J.leftKnee, J.leftAnkle)); return Math.max(...l) - Math.min(...l); };
    const raw = Array.from({ length: 150 }, (_, i) => squat(1000 + i * STEP, 0.02)), out = run(150, (i) => raw[i]);
    expect(lengths(raw)).toBeGreaterThan(0.08);
    expect(lengths(out)).toBeLessThan(0.02);
  });

  it('puts swapped legs back', () => {
    const out = run(80, (i) => { const f = squat(1000 + i * STEP, 0.003); return i > 40 && i < 45 ? swap(f, LEGS) : f; });
    for (let i = 41; i < 45; i++) expect(apart(out[i]!, J.leftAnkle, J.leftAnkle, squat(1000 + i * STEP))).toBeLessThan(0.05);
  });

  it('gives in when the tracker keeps the other side for longer', () => {
    const out = run(170, (i) => { const f = squat(1000 + i * STEP); return i > 40 ? swap(f, LEGS) : f; });
    // The toes still point the same way, so it takes three seconds.
    expect(apart(out[100]!, J.rightAnkle, J.rightAnkle, squat(1000 + 100 * STEP))).toBeLessThan(0.05);
    expect(apart(out[165]!, J.rightAnkle, J.leftAnkle, squat(1000 + 165 * STEP))).toBeLessThan(0.05);
  });

  it('leaves out a joint that jumps away for one picture, and says so', () => {
    const out = run(60, (i) => { const f = squat(1000 + i * STEP); if (i === 40) { f.joints[J.leftWrist * 3] += 0.8; } return f; });
    expect(out[40]!.guessed).toEqual([J.leftWrist]);
    expect(out[40]!.picture![J.leftWrist * 3 + 2]).toBe(0);
    expect(apart(out[40]!, J.leftWrist, J.leftWrist, squat(1000 + 40 * STEP))).toBeLessThan(0.08);
    expect(out[41]!.guessed).toEqual([]);
  });

  it('bridges 200 ms without a body, marks it as not measured, and then says nobody is there', () => {
    const out = run(80, (i) => (i >= 40 && i < 60 ? null : squat(1000 + i * STEP)));
    expect(out[45]!.guessed).toHaveLength(33);
    expect(out[45]!.picture!.filter((_, i) => i % 3 === 2).every((v) => v === 0)).toBe(true);
    expect(out[47]).toBeNull();
    expect(out[60]!.guessed).toEqual([]);
  });

  it('stays with the player when the tracker takes the person behind', () => {
    const out = run(90, (i) => (i >= 40 && i < 60 ? seen(squatFrame(0).joints, 1000 + i * STEP, 0.16, 0.25) : squat(1000 + i * STEP)));
    for (let i = 40; i < 60; i++) expect(out[i] === null || out[i]!.guessed.length === 33).toBe(true);
    expect(apart(out[62]!, J.leftHip, J.leftHip, squat(1000 + 62 * STEP))).toBeLessThan(0.05);
  });

  it('takes a new place after a while, or it would wait for ever', () => {
    const out = run(120, (i) => (i < 40 ? squat(1000 + i * STEP) : seen(squatFrame(1000 + i * STEP).joints, 1000 + i * STEP, SIZE, 0.2)));
    expect(out[45]?.guessed.length ?? 33).toBe(33);
    expect(out[70]!.guessed).toEqual([]);
  });

  it('does not smooth a kick away: a foot at 8 m/s is at most 5 cm behind', () => {
    const kick = (i: number) => { const j = [...squatFrame(0).joints], up = Math.max(0, Math.min(1, (i - 60) / 8)), e = up * up * (3 - 2 * up); for (const k of [J.leftAnkle, J.leftHeel, J.leftFoot]) { j[k * 3] += 0.7 * e; j[k * 3 + 1] += 0.9 * e; } j[J.leftKnee * 3] += 0.3 * e; j[J.leftKnee * 3 + 1] += 0.35 * e; return j; };
    const s = new Steady(); let worst = 0;
    for (let i = 0; i < 80; i++) { const t = 1000 + (i * 1000) / 60, f = s.push(seen(kick(i), t), t)!; const p = kick(i); worst = Math.max(worst, Math.hypot(f.picture![J.leftFoot * 3] - (AT + p[J.leftFoot * 3] * SIZE), f.picture![J.leftFoot * 3 + 1] - (0.8 - p[J.leftFoot * 3 + 1] * SIZE)) / SIZE); }
    expect(worst).toBeLessThan(0.05);
  });

  it('keeps standing feet on their place while the tracker lets them wander', () => {
    const raw = Array.from({ length: 120 }, (_, i) => { const f = seen([...squatFrame(0).joints], 1000 + i * STEP); for (const k of [J.leftHeel, J.leftFoot]) f.joints[k * 3] += 0.03 * Math.sin(i / 6); return f; });
    const out = run(120, (i) => raw[i]).slice(30).map((f) => point(f!, J.leftFoot)[0]);
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.02);
  });

  it('settles the replay: glitches of two pictures go, bones keep their length, and the body stays where it was', () => {
    const raw = Array.from({ length: 120 }, (_, i) => { const f = squat(1000 + i * STEP, 0.012); if (i === 50 || i === 51) f.joints[J.rightAnkle * 3 + 2] += 0.4; return f; });
    const out = settle(raw), bone = out.map((f) => apart(f, J.leftHip, J.leftKnee));
    expect(Math.max(...bone) - Math.min(...bone)).toBeLessThan(0.01);
    out.forEach((f, i) => { for (const j of [J.leftKnee, J.rightKnee, J.rightAnkle, J.leftShoulder]) expect(apart(f, j, j, squat(1000 + i * STEP))).toBeLessThan(0.05); });
    expect(raw[50].joints).not.toBe(out[50].joints);
  });

  /** The deepest moment of the squat, seen from the side, with one arm and one leg hidden: the tracker makes those up anew in every picture. */
  const deep = Array.from({ length: 120 }, (_, i) => 1000 + i * STEP).reduce((a, t) => (point(squat(t), J.leftHip)[1] < point(squat(a), J.leftHip)[1] ? t : a));
  const far = point(squat(deep), J.leftHip)[2] < point(squat(deep), J.rightHip)[2] ? 0 : 1, near = 1 - far;
  const crouch = (i: number, wild: number, step = 0): PoseFrame => {
    const f = { ...squat(deep, 0.008), t: 1000 + i * STEP };
    for (const j of [25, 27, 29, 31, 13, 15, 17, 19, 21]) { for (let c = 0; c < 3; c++) f.joints[(j + far) * 3 + c] += noise() * wild; if (j > 24) f.joints[(j + far) * 3] += step; f.picture![(j + far) * 3 + 2] = 0.35; }
    return f;
  };
  const angle = (f: PoseFrame, a: number, b: number, g: PoseFrame) => { const u = point(f, b).map((v, c) => v - point(f, a)[c]), w = point(g, b).map((v, c) => v - point(g, a)[c]); return (Math.acos(Math.min(1, u.reduce((q, v, c) => q + v * w[c], 0) / Math.hypot(...u) / Math.hypot(...w))) * 180) / Math.PI; };

  it('holds a deep crouch from the side still, and the hidden arm and leg do what the ones in view do', () => {
    const raw = Array.from({ length: 90 }, (_, i) => crouch(i, 0.05)), out = run(90, (i) => raw[i]) as PoseFrame[];
    const shake = (fs: PoseFrame[], side: number) => { let sum = 0, n = 0; for (let i = 40; i < 90; i++) for (const [a, b] of [[23, 25], [25, 27], [11, 13], [13, 15]]) { sum += angle(fs[i - 1], a + side, b + side, fs[i]); n++; } return sum / n; };
    expect(shake(out, near)).toBeLessThan(shake(raw, near) / 3);
    expect(shake(out, far)).toBeLessThan(shake(raw, far) / 8);
    for (let i = 40; i < 90; i++) expect(angle(out[i], J.leftKnee + far, J.leftHip + far, squat(deep))).toBeLessThan(8);
  });

  it('leaves a hidden leg where it is when it took a step', () => {
    const out = run(90, (i) => crouch(i, 0.01, 0.7)) as PoseFrame[];
    for (let i = 40; i < 90; i++) expect(Math.abs(point(out[i], J.leftAnkle + far)[0] - point(squat(deep), J.leftAnkle + far)[0] - 0.7)).toBeLessThan(0.1);
  });

  /** At a desk, 1.4 picture heights for a metre: the hips are under the picture, and the tracker folds a knee up to the chest. `head` is where the nose is. */
  const desk = (i: number, head: number, size = 1.4): PoseFrame => {
    const f = { ...squat(1000), t: 1000 + i * STEP }, nose = point(f, J.nose)[1], picture = [...f.picture!];
    for (let c = 0; c < 3; c++) f.joints[J.leftKnee * 3 + c] = point(f, J.leftShoulder)[c] + [0, -0.15, 0.2][c] + noise() * 0.06;
    f.joints[J.leftWrist * 3 + 1] += 0.3 * Math.sin(i / 5);
    for (let j = 0; j < 33; j++) { picture[j * 3] = 0.9 + point(f, j)[0] * size; picture[j * 3 + 1] = head + (nose - point(f, j)[1]) * size; if (j > 24) picture[j * 3 + 2] = 0.3; }
    return { ...f, picture };
  };

  it('knows a player at a desk, one who stands near, and a whole body', () => {
    expect(stance(desk(0, 0.45))).toBe('sitting');
    expect(stance(desk(0, 0.05))).toBe('upper');
    expect(stance(squat(1000))).toBe('whole');
    expect(stance(squat(deep))).toBe('whole');
  });

  it('sits still on both feet at a desk, while the hands go on as they move', () => {
    const raw = Array.from({ length: 90 }, (_, i) => desk(i, 0.45)), out = run(90, (i) => raw[i]) as PoseFrame[];
    for (let i = 1; i < 90; i++) {
      for (const j of [23, 24, 25, 26, 27, 28, 31, 32]) expect(apart(out[i], j, j, out[i - 1])).toBeLessThan(0.01);
      expect(point(out[i], J.leftKnee)[1]).toBeCloseTo(point(out[i], J.leftHip)[1], 1);
      expect(point(out[i], J.leftFoot)[1]).toBeLessThan(0.05);
      expect(out[i].picture![J.leftKnee * 3 + 2]).toBe(0);
    }
    const hand = out.slice(30).map((f) => point(f, J.leftWrist)[1] - point(f, J.leftShoulder)[1]);
    expect(Math.max(...hand) - Math.min(...hand)).toBeGreaterThan(0.45);
  });

  it('takes a deep crouch for a crouch, and not for a chair, also when the tracker is unsure of the feet', () => {
    const f = squat(deep), picture = f.picture!.map((v, n) => (n % 3 === 2 && n > 27 * 3 ? 0.1 : n % 3 === 2 && n > 25 * 3 ? 0.7 : v));
    expect(stance({ ...f, picture })).toBe('whole');
  });

  it('jumps with the player when the tracker finds the legs only just before', () => {
    // Off the floor in picture 60, 45 cm up and down again in 0.6 s. The legs are unseen until 0.15 s before that.
    const up = (i: number) => { const t = (i - 60) * STEP / 1000; return t < 0 || t > 0.6 ? 0 : 5 * t * (0.6 - t); };
    const raw = Array.from({ length: 90 }, (_, i) => { const f = seen(squatFrame(1000).joints.map((v, n) => v + (n % 3 === 1 ? up(i) : 0) + noise() * 0.005), 1000 + i * STEP); return i < 55 ? { ...f, picture: f.picture!.map((v, n) => (n % 3 === 2 && n > 25 * 3 ? 0.05 : v)) } : f; });
    const out = run(90, (i) => raw[i]);
    expect(out[54]!.stance).toBe('upper');
    for (let i = 60; i < 90; i++) for (const j of [J.leftAnkle, J.rightAnkle]) expect(Math.abs(point(out[i]!, j)[1] - point(raw[i], j)[1])).toBeLessThan(0.06);
  });

  it('takes half a second to believe that the legs are gone, a moment that they are back, and goes there softly', () => {
    const s = new Steady(), out = Array.from({ length: 180 }, (_, i) => s.push(i % 40 === 20 || (i > 60 && i < 120) ? { ...desk(i, 0.05, SIZE * 1.1) , picture: desk(i, 0.05, SIZE * 1.1).picture!.map((v, n) => (n > 74 && n % 3 === 2 ? 0.1 : v)) } : squat(1000 + i * STEP), 1000 + i * STEP)!);
    expect(out.slice(0, 74).every((f) => f.stance === 'whole')).toBe(true);
    expect(out[80].stance).toBe('upper');
    expect(out[118].stance).toBe('upper');
    expect(out[140].stance).toBe('whole');
    for (let i = 1; i < 180; i++) expect(apart(out[i], J.rightAnkle, J.rightAnkle, out[i - 1])).toBeLessThan(0.12);
    expect(apart(out[170], J.leftKnee, J.leftKnee, squat(1000 + 170 * STEP))).toBeLessThan(0.05);
  });
});
