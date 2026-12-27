import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Joints } from '../blender/joints';
import { stop, within } from '../src/joints';
import { practiceFrame } from '../src/practice';
import type { Pose, Solids } from '../src/solids';
import { COLD } from '../src/stage';
import { build, ids, movesOf } from './bodies';

const DEG = 180 / Math.PI, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const people = ids.map((id) => ({ id, ...build(id), moves: movesOf(id) }));
type Turns = Map<string, THREE.Quaternion>;
const turnsOf = (body: unknown) => (body as { turned: Turns }).turned;
const from = (t: Turns, a: string, b: string) => t.get(a)!.clone().invert().multiply(t.get(b)!);

/** The joints of a pose in degrees, measured from the bones themselves and not with the code that limits them. */
function joints(t: Turns, at: Map<string, THREE.Vector3>) {
  const way = (a: string, b: string) => at.get(b)!.clone().sub(at.get(a)!).normalize(), out: Record<string, number> = {};
  for (const S of ['Left', 'Right']) {
    const shin0 = way(`${S}Leg`, `${S}Foot`), shin = shin0.clone().applyQuaternion(from(t, `${S}UpLeg`, `${S}Leg`));
    out[`${S} knee sideways`] = Math.abs(Math.asin(shin.x) - Math.asin(shin0.x)) * DEG;
    out[`${S} knee backwards`] = -Math.atan2(-shin.z, -shin.y) * DEG;
    const upper = way(`${S}Arm`, `${S}ForeArm`), fore0 = way(`${S}ForeArm`, `${S}Hand`), hinge = V().crossVectors(upper, fore0).normalize();
    out[`${S} elbow sideways`] = Math.abs(Math.asin(fore0.applyQuaternion(from(t, `${S}Arm`, `${S}ForeArm`)).dot(hinge))) * DEG;
    const foot = from(t, `${S}Leg`, `${S}Foot`), toe = V(0, 0, 1).applyQuaternion(foot);
    out[`${S} toes up`] = Math.atan2(toe.y, toe.z) * DEG; out[`${S} toes down`] = -out[`${S} toes up`];
    out[`${S} foot rolled`] = Math.abs(Math.asin(V(1).applyQuaternion(foot).y)) * DEG; out[`${S} foot turned`] = Math.abs(Math.asin(toe.x)) * DEG;
  }
  const neck = V(0, 1).applyQuaternion(from(t, 'Spine2', 'Head'));
  out['neck bent'] = neck.angleTo(V(0, 1)) * DEG;
  return out;
}
const MOST: Record<string, number> = { 'knee sideways': 18, 'knee backwards': 8, 'elbow sideways': 18, 'toes up': 36, 'toes down': 60, 'foot rolled': 32, 'foot turned': 30, 'neck bent': 68 };

describe('joints', () => {
  it('stop softly at their end', () => {
    expect(stop(10, -30, 50)).toBe(10);
    expect(stop(500, -30, 50)).toBeCloseTo(50, 3);
    expect(stop(-500, -30, 50)).toBeCloseTo(-30, 3);
    for (let v = -90, last = -Infinity; v < 90; v++) { const now = stop(v, -30, 50); expect(now).toBeGreaterThan(last); last = now; }
    const round = within(new THREE.Quaternion().setFromAxisAngle(V(0.3, 1, 0.2).normalize(), 3.1), 'Foot');
    expect(2 * Math.acos(Math.abs(round.w)) * DEG).toBeLessThan(45);
  });

  it('put a knee that bends backwards in front, and leave hip and ankle where they are', () => {
    const { person } = people[0], bones = person.skeleton(), names = bones.map((b) => b.name), at = new Map(bones.map((b) => [b.name, b.at]));
    const tools = new Joints(names, bones.map((b) => (b.parent ? names.indexOf(b.parent) : -1)), (n) => at.get(n)!, 60);
    const pose = names.map(() => new THREE.Quaternion()), n = (s: string) => names.indexOf(s);
    pose[n('LeftLeg')].setFromAxisAngle(V(1), -0.7); pose[n('LeftFoot')].copy(pose[n('LeftLeg')]);
    const thigh = at.get('LeftLeg')!.clone().sub(at.get('LeftUpLeg')!), shin = at.get('LeftFoot')!.clone().sub(at.get('LeftLeg')!);
    const ankle = () => thigh.clone().applyQuaternion(pose[n('LeftUpLeg')]).add(shin.clone().applyQuaternion(pose[n('LeftLeg')])), was = ankle();
    tools.bound([pose]);
    expect(ankle().distanceTo(was)).toBeLessThan(0.002);
    expect(joints(new Map(names.map((b, i) => [b, pose[i]])), at)['Left knee backwards']).toBeLessThan(-25);
  });

  it.each(people)('$id moves like a person in every motion: no joint bends the wrong way or faster than muscles can', ({ person, moves }) => {
    const at = new Map(person.skeleton().map((b) => [b.name, b.at]));
    for (const m of moves.list) {
      let before: Turns | null = null;
      for (let i = 0; i < m.frames; i++) {
        person.play(moves, m, i / moves.fps);
        const now: Turns = new Map([...turnsOf(person)].map(([k, q]) => [k, q.clone()]));
        for (const [k, v] of Object.entries(joints(now, at))) if (v > MOST[k.replace(/^(Left|Right) /, '')]) expect.fail(`${m.id}: ${k} ${v.toFixed(0)} at ${(i / moves.fps).toFixed(2)}`);
        // A pitcher's forearm is the fastest: about 2300 degrees a second between two frames.
        if (before) for (const [k, q] of now) if (!/Hand./.test(k) && q.angleTo(before.get(k)!) * DEG * moves.fps > 3000) expect.fail(`${m.id}: ${k} jumps at ${(i / moves.fps).toFixed(2)}`);
        before = now;
      }
    }
  });

  it('keep the chin off the chest and shoulders, also when the camera moves the body', () => {
    const out = V();
    for (const { id, person, moves } of people) {
      const pose = () => { const p = person as unknown as { now: Pose; solids: Solids }; return p.solids.chin(p.now, out); };
      for (const m of moves.list) for (let t = 0; t < moves.length(m); t += 0.1) { person.play(moves, m, t); expect(pose(), `${id} ${m.id} at ${t}`).toBeLessThan(0.015); }
      const f = practiceFrame(0);
      // Someone who looks at their own feet.
      for (const k of [0, 9, 10]) { f.joints[k * 3 + 1] -= 0.12; f.joints[k * 3 + 2] -= 0.04; }
      person.pose(f, COLD);
      expect(pose(), id).toBeLessThan(0.01);
    }
  });
});

describe('weight', () => {
  /** Shares of the whole body for young athletes, from de Leva 1996: men, then women. Arms and legs count twice. */
  const LEVA: Record<string, [number, number]> = { thigh: [0.1416, 0.1478], shin: [0.0433, 0.0481], upperarm: [0.0271, 0.0255], forearm: [0.0162, 0.0138], hand: [0.0061, 0.0056], foot: [0.0137, 0.0129] };
  const PART: [RegExp, string][] = [[/Hand/, 'hand'], [/ForeArm/, 'forearm'], [/Arm/, 'upperarm'], [/UpLeg/, 'thigh'], [/Leg/, 'shin'], [/Foot|Toe/, 'foot'], [/Neck|Head/, 'head'], [/./, 'trunk']];
  // These are athletes in clothes, not averages: strong arms are heavier and a lean thigh is lighter. So a part may be 3 hundredths off.
  it.each(people)('$id carries it where a real body does', ({ id, person }) => {
    const sum: Record<string, number> = {};
    for (const w of person.solids.weights) { const k = PART.find(([r]) => r.test(w.bone))![1]; sum[k] = (sum[k] ?? 0) + w.share; }
    expect(Object.values(sum).reduce((a, b) => a + b)).toBeCloseTo(1, 6);
    for (const [k, two] of Object.entries(LEVA)) expect(Math.abs(sum[k] / 2 - two[/leo|dev|sam|tane/.test(id) ? 0 : 1]), `${id} ${k} ${(sum[k] * 50).toFixed(1)}%`).toBeLessThan(0.03);
    expect(sum.trunk, id).toBeGreaterThan(0.38); expect(sum.trunk, id).toBeLessThan(0.52);
    expect(sum.head, id).toBeGreaterThan(0.045); expect(sum.head, id).toBeLessThan(0.085);
  });
  it.each(people)('$id balances over the feet when standing', ({ person }) => {
    person.pose(practiceFrame(0), COLD);
    const middle = person.balance(), feet = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'].map((b) => person.place(b));
    expect(middle.x).toBeGreaterThan(Math.min(...feet.map((v) => v.x))); expect(middle.x).toBeLessThan(Math.max(...feet.map((v) => v.x)));
    expect(middle.y / person.place('Head').y).toBeGreaterThan(0.55); expect(middle.y / person.place('Head').y).toBeLessThan(0.75);
  });
});

describe('shoes', () => {
  it.each(people)('$id wears firm ones: the shoe only bends at the ball of the foot, and faces outward', ({ skins }) => {
    const shoes = skins.find((s) => /shoes/.test(s.name))!, { position: p, normal: n, skinIndex: k, skinWeight: w } = shoes.geometry.attributes, names = shoes.skeleton.bones.map((b) => b.name);
    let sock = 0, out = 0;
    for (let i = 0; i < p.count; i++) {
      const used = [0, 1, 2, 3].filter((j) => w.getComponent(i, j) > 0.01).map((j) => names[k.getComponent(i, j)]);
      expect(used.every((b) => /(Foot|ToeBase|Leg)$/.test(b) && !/UpLeg/.test(b)), used.join()).toBe(true);
      // Below the ankle the shin has no say, so the shoe cannot wobble along with it.
      if (p.getY(i) < 0.055) expect(used.some((b) => /Leg$/.test(b)), used.join()).toBe(false);
      if (p.getY(i) > 0.14 && p.getY(i) < 0.18) { sock++; const s = Math.sign(p.getX(i)), mid = s * 0.5 * (Math.max(...xs(p, s)) + Math.min(...xs(p, s))); if ((p.getX(i) * s - mid * s) * n.getX(i) * s >= 0) out++; }
    }
    expect(sock).toBeGreaterThan(50);
    expect(out / sock).toBeGreaterThan(0.85);
  });
});
/** How far a sock reaches to both sides, on one leg. */
const kept = new WeakMap<object, Record<string, number[]>>();
function xs(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, side: number): number[] {
  const all = kept.get(p) ?? {}; kept.set(p, all);
  return all[side] ??= Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.sign(p.getX(i)) === side && p.getY(i) > 0.14 && p.getY(i) < 0.18).map((i) => p.getX(i) * side);
}
