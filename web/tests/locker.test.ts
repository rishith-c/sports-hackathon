import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readAvatar } from '../src/cloud/avatar';
import { ACTS, bodyFrame, placeOf, reaction, still, Turntable, type Body } from '../src/cloud/locker';
import { pull, touched } from '../src/cloud/locker-look';
import { J } from '../src/types';
import { wear } from '../src/cloud/look-words';
import { EXAMPLES, nextNumber, STEPS, typedNumber } from '../src/ui/locker';

const plain = readAvatar({});
const dist = (j: number[], a: number, b: number) => Math.hypot(...[0, 1, 2].map((i) => j[a * 3 + i] - j[b * 3 + i]));
/** The pose of an act at a moment, straight from its keys at that key. */
const posed = (add: Partial<Body>) => { const b = still(); for (const [c, v] of Object.entries(add)) b[c as keyof Body] += v; return bodyFrame(b).joints; };

describe('the athlete on the platform', () => {
  it('never stretches a limb and keeps its feet on the ground, at every key of every movement', () => {
    for (const act of Object.values(ACTS)) for (const t of new Set(Object.values(act.keys).flatMap((k) => k.map(([at]) => at)))) {
      const add = Object.fromEntries(Object.entries(act.keys).map(([c, k]) => [c, (k.find(([at]) => at >= t) ?? k[k.length - 1])[1]])), j = posed(add);
      for (const [a, b, long] of [[J.leftHip, J.leftKnee, 0.4499], [J.rightHip, J.rightKnee, 0.4499], [J.leftKnee, J.leftAnkle, 0.382], [J.rightKnee, J.rightAnkle, 0.382], [J.leftShoulder, J.leftElbow, 0.2845], [J.rightElbow, J.rightWrist, 0.2332]]) expect(dist(j, a, b)).toBeCloseTo(long, 3);
      expect(Math.min(j[J.leftFoot * 3 + 1], j[J.leftHeel * 3 + 1], j[J.rightFoot * 3 + 1], j[J.rightHeel * 3 + 1])).toBeGreaterThan(0);
      expect(j.every(Number.isFinite)).toBe(true);
    }
  });

  it('starts and ends every movement where it stands, so it never jumps', () => {
    // Only the pose for the last picture stays, until the player goes back or on.
    for (const [name, act] of Object.entries(ACTS)) for (const k of Object.values(act.keys)) {
      expect(k[0][1]).toBe(0); if (name !== 'proud') expect(k[k.length - 1][1]).toBe(0);
      for (let i = 1; i < k.length; i++) expect(k[i][0]).toBeGreaterThan(k[i - 1][0]);
      expect(k[k.length - 1][0]).toBeLessThanOrEqual(act.len + 0.13);
    }
  });

  it('answers a change with the movement that fits', () => {
    expect(reaction(plain, plain)).toBeNull();
    expect(reaction(plain, { ...plain, shoes: 'runner' })).toBe('shoes');
    expect(reaction(plain, { ...plain, number: 7 })).toBe('chest');
    expect(reaction(plain, { ...plain, visor: 'wide', shell: 'cobalt' })).toBe('whole');
    expect([placeOf('visor'), placeOf('head'), placeOf('shoes'), placeOf('number'), placeOf('build'), placeOf(null)]).toEqual(['head', 'head', 'feet', 'chest', 'all', 'all']);
  });
});

describe('the turning platform', () => {
  const run = (t: Turntable, s: number) => { for (let i = 0; i < s * 60; i++) t.step(1 / 60); };
  it('follows the hand with weight, runs on when let go and comes to rest', () => {
    const t = new Turntable();
    t.hold(); t.pull(1); t.step(1 / 60);
    expect(t.angle).toBeLessThan(0.2);
    run(t, 0.12); t.letGo();
    const at = t.angle; run(t, 0.5); expect(t.angle).toBeGreaterThan(at + 0.05);
    run(t, 8); const rest = t.angle; run(t, 1); expect(t.angle).toBeCloseTo(rest, 3);
  });
  it('glides home the short way without overshoot, or once round first', () => {
    const t = new Turntable(); t.angle = 6; t.to(0); run(t, 6);
    expect(t.angle).toBeCloseTo(Math.PI * 2, 2);
    t.to(0, 1); let most = 0; for (let i = 0; i < 480; i++) { t.step(1 / 60); most = Math.max(most, t.angle); }
    expect(t.angle).toBeCloseTo(Math.PI * 4, 2); expect(most).toBeLessThan(Math.PI * 4 + 0.01);
  });
});

describe('the panel', () => {
  it('offers every part of the avatar, each choice with a name', () => {
    const ROWS = Object.values(STEPS).flat().flatMap((s) => s.rows);
    expect([...new Set([...ROWS.map((r) => r.part), 'number', 'body'])].sort()).toEqual(Object.keys(plain).sort());
    for (const r of ROWS) for (const o of Object.values(r.options)) expect(o.name).toMatch(/^[A-Z]/);
  });
  it('counts the number from 0 to 99 and through no number', () => {
    expect([nextNumber(null, 1), nextNumber(7, 1), nextNumber(99, 1), nextNumber(null, -1), nextNumber(0, -1)]).toEqual([0, 8, null, 99, null]);
    expect([typedNumber(''), typedNumber('7'), typedNumber('07'), typedNumber('123'), typedNumber('a')]).toEqual([null, 7, 7, 23, null]);
  });
});

describe('touching the athlete', () => {
  const frame = bodyFrame(still()), at = (y: number, z = 0, human = false) => touched(new THREE.Ray(new THREE.Vector3(5, y, z), new THREE.Vector3(-1, 0, 0)), frame, human);
  it('finds the part under the pointer, on the machine and on the human', () => {
    expect([at(1.6), at(1.69), at(1.25), at(1.0), at(3)]).toEqual(['visor', 'head', 'number', 'base', null]);
    expect([at(1.6, 0, true), at(1.69, 0, true), at(1.25, 0, true), at(0.95, 0, true)]).toEqual(['skin', 'hair', 'number', 'jersey']);
    expect(at(0.05, frame.joints[J.leftFoot * 3 + 2])).toBe('shoes');
  });
  it('pulls a new piece on without passing the body', () => {
    let last = 1; for (let u = 0; u <= 1.001; u += 0.01) { const d = pull(u); expect(d).toBeLessThanOrEqual(last + 1e-9); expect(d).toBeGreaterThanOrEqual(0); last = d; }
    expect([pull(0), pull(1)]).toEqual([1, 0]);
  });
});

describe('the field for words', () => {
  it('suggests only words it understands', () => {
    const machine = readAvatar({ body: 'machine' }), human = readAvatar({ body: 'human' });
    expect(wear(EXAMPLES.machine, machine)).toEqual({ ...machine, shell: 'copper', visor: 'wide', number: 23 });
    expect(wear(EXAMPLES.human, human)).toEqual({ ...human, jersey: 'rust', hair: 'shaved', number: 23 });
  });
});
