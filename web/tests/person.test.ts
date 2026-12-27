import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type Person } from '../src/person';
import { practiceFrame, pushupFrame } from '../src/practice';
import { COLD } from '../src/stage';
import { J, type PoseFrame } from '../src/types';
import { build, ids, movesOf } from './bodies';

const people = ids.map((id) => ({ id, body: build(id).person, moves: movesOf(id) })), moves = people[0].moves;
const at = (f: PoseFrame, i: number) => new THREE.Vector3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
const angle = (f: PoseFrame, a: number, b: number, c: number) => at(f, a).sub(at(f, b)).angleTo(at(f, c).sub(at(f, b))) * 180 / Math.PI;
/** Where a bone really is on screen, from three.js itself. */
const world = (body: Person, name: string) => { let v = new THREE.Vector3(); body.group.updateMatrixWorld(true); body.group.traverse((o) => { if (o.name.endsWith(name)) v = o.getWorldPosition(new THREE.Vector3()); }); return v; };

describe('recorded motions', () => {
  it('has the two jumps the app is about, and many more', () => {
    expect(moves.list.length).toBeGreaterThanOrEqual(25);
    for (const id of ['broadjump', 'highjump', 'squat', 'run', 'freethrow']) expect(moves.find(id).frames).toBeGreaterThan(10);
  });

  it.each(people)('$id can do every motion without sinking into the floor, floating or stretching', ({ body, moves }) => {
    body.pose(practiceFrame(0), COLD);
    const start = body.frame(0), bones: [number, number][] = [[J.leftHip, J.leftKnee], [J.rightKnee, J.rightAnkle], [J.leftShoulder, J.leftElbow], [J.rightElbow, J.rightWrist]];
    const lengths = bones.map(([a, b]) => at(start, a).distanceTo(at(start, b)));
    for (const move of moves.list) {
      let lowest = Infinity;
      for (let t = 0; t <= moves.length(move) + 0.4; t += 0.1) {
        body.play(moves, move, t);
        const f = body.frame(t);
        expect(f.joints.every(Number.isFinite), `${move.id} at ${t}`).toBe(true);
        lowest = Math.min(lowest, f.footHeight);
        bones.forEach(([a, b], i) => expect(at(f, a).distanceTo(at(f, b)), `${move.id} at ${t}`).toBeCloseTo(lengths[i], 4));
      }
      expect(lowest, move.id).toBeGreaterThan(-0.09);
      expect(lowest, move.id).toBeLessThan(0.05);
    }
  });

  it('leaves the floor in a jump and lands again', () => {
    const { body } = people[0], heights = (id: string) => { const m = moves.find(id), out: number[] = []; for (let t = 0; t <= moves.length(m); t += 1 / 60) { body.play(moves, m, t); out.push(body.frame(t).footHeight); } return out; };
    for (const [id, least] of [['highjump', 0.2], ['broadjump', 0.1]] as const) {
      const h = heights(id), top = h.indexOf(Math.max(...h)), from = h.slice(0, top).map((v) => v < 0.01).lastIndexOf(true), to = h.findIndex((v, i) => i > top && v < 0.01), air = (to - from) / 60;
      expect(Math.max(...h), id).toBeGreaterThan(least);
      // Gravity decides how high someone gets in that time. Toes that point down take away a little, and pulled up feet add some.
      expect(Math.abs(Math.max(...h) - (9.81 * air ** 2) / 8), id).toBeLessThan(0.07);
      expect(Math.abs(h[0]), id).toBeLessThan(0.06);
      expect(Math.abs(h[h.length - 1]), id).toBeLessThan(0.06);
    }
  });

  it('repeats a run without a jump in the pose', () => {
    const { body } = people[0], run = moves.find('run'), end = moves.length(run);
    body.play(moves, run, end - 0.001); const a = body.frame(0);
    body.play(moves, run, end + 0.001); const b = body.frame(0);
    for (let i = 0; i < 33; i++) expect(at(a, i).distanceTo(at(b, i))).toBeLessThan(0.12);
  });
});

describe('following the camera', () => {
  const bends = [[J.leftShoulder, J.leftElbow, J.leftWrist], [J.rightShoulder, J.rightElbow, J.rightWrist], [J.leftHip, J.leftKnee, J.leftAnkle], [J.rightHip, J.rightKnee, J.rightAnkle]];
  it('bends elbows and knees as far as the tracked person', () => {
    const { body } = people[0];
    body.solid = false;
    for (const make of [practiceFrame, (t: number) => pushupFrame(t)]) for (let t = 0; t < 2600; t += 130) {
      const f = make(t);
      body.pose(f, COLD);
      const mine = body.frame(t);
      for (const [a, b, c] of bends) expect(Math.abs(angle(mine, a, b, c) - angle(f, a, b, c)), `joint ${b} at ${t}`).toBeLessThan(3);
    }
    body.solid = true;
  });

  it('only leaves the tracked pose where an arm or leg would go into the body', () => {
    for (const { id, body } of people) for (let t = 0; t < 2600; t += 130) {
      const f = practiceFrame(t);
      body.solid = false; body.pose(f, COLD);
      const free = body.frame(t), inside = body.overlap() > 0.0005;
      body.solid = true; body.pose(f, COLD);
      const mine = body.frame(t);
      expect(body.overlap(), `${id} at ${t}`).toBeLessThan(0.005);
      for (const [a, b, c] of bends) {
        const off = Math.abs(angle(mine, a, b, c) - angle(free, a, b, c));
        if (!inside) expect(off, `${id} joint ${b} at ${t}`).toBeLessThan(0.5);
      }
    }
  });

  it('stands where the tracked feet are, whoever it is', () => {
    for (const { body } of people) for (const t of [0, 900, 1900]) {
      const f = practiceFrame(t);
      body.pose(f, COLD);
      const mine = body.frame(t), feet = (g: PoseFrame) => at(g, J.leftAnkle).lerp(at(g, J.rightAnkle), 0.5).setY(0);
      expect(feet(mine).distanceTo(feet(f))).toBeLessThan(0.001);
      expect(Math.abs(mine.footHeight - f.footHeight)).toBeLessThan(0.001);
    }
  });

  it('really moves the bones on screen, also in a mirror', () => {
    const { body } = people[1], parent = new THREE.Group();
    body.play(moves, moves.find('kick'), 1.6);
    const f = body.frame(0);
    expect(world(body, 'LeftFoot').distanceTo(at(f, J.leftAnkle))).toBeLessThan(0.002);
    expect(world(body, 'RightHand').distanceTo(at(f, J.rightWrist))).toBeLessThan(0.002);
    parent.scale.x = -1; parent.add(body.group); parent.updateMatrixWorld(true);
    body.play(moves, moves.find('kick'), 1.6);
    parent.updateMatrixWorld(true);
    const seen = world(body, 'LeftFoot'), real = at(f, J.leftAnkle);
    expect(seen.distanceTo(real.setX(-real.x))).toBeLessThan(0.002);
  });
});
