import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import light from '../src/cloud/assets/figure-far.json';
import map from '../src/cloud/assets/figure.json';
import { closed, paddle, pickleball } from '../src/cloud/pickle';
import { BALL, KITCHEN, NET, paddleAt, PICKLEBALL, type Sample } from '../src/cloud/pickle-moves';
import { J } from '../src/types';

const { dink, serve } = PICKLEBALL, all = Object.entries(PICKLEBALL), DEG = 180 / Math.PI;
const joint = (s: Sample, t: number, i: number) => s.pose(t).joints.slice(i * 3, i * 3 + 3), sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]), dot = (a: number[], b: number[]) => a.reduce((q, v, i) => q + v * b[i], 0), len = (a: number[]) => Math.hypot(...a);
const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / len(a) / len(b)))) * DEG;
const bent = (s: Sample, t: number, a: number, b: number, c: number) => angle(sub(joint(s, t, a), joint(s, t, b)), sub(joint(s, t, c), joint(s, t, b)));
/** From hanging down, as the counter measures it: 90 is straight ahead. */
const swing = (s: Sample, t: number, a: number, b: number) => { const d = sub(joint(s, t, b), joint(s, t, a)); return Math.atan2(d[0], -d[1]) * DEG; };
const speed = (s: Sample, t: number) => len(sub(joint(s, t + 5, J.rightWrist), joint(s, t - 5, J.rightWrist))) * 100;

describe.each(all)('%s', (_, s) => {
  it('keeps the feet on the ground and every bone its own length', () => {
    const toes = [J.leftFoot, J.rightFoot].map((i) => joint(s, 0, i));
    for (let t = 0; t < s.length; t += 20) {
      [J.leftFoot, J.rightFoot].forEach((i, k) => { expect(len(sub(joint(s, t, i), toes[k]))).toBeLessThan(1e-9); expect(joint(s, t, i)[1]).toBe(0); });
      expect(s.pose(t).footHeight).toBe(0);
      for (const [a, b, l] of [[J.leftHip, J.leftKnee, 0.3968], [J.rightHip, J.rightKnee, 0.3968], [J.leftKnee, J.leftAnkle, 0.4308], [J.rightKnee, J.rightAnkle, 0.4308], [J.leftShoulder, J.leftElbow, 0.2506], [J.rightShoulder, J.rightElbow, 0.2506], [J.leftElbow, J.leftWrist, 0.2515], [J.rightElbow, J.rightWrist, 0.2515]] as const) expect(Math.abs(len(sub(joint(s, t, a), joint(s, t, b))) - l), `${a}-${b} at ${t}`).toBeLessThan(0.002);
    }
  });

  it('never bends a wrist, elbow or knee further than a person can', () => {
    for (let t = 0; t < s.length; t += 20) {
      const w = joint(s, t, J.rightWrist), hand = sub(joint(s, t, J.rightIndex).map((v, i) => (v + joint(s, t, 18)[i]) / 2), w);
      expect(angle(hand, sub(w, joint(s, t, J.rightElbow))), `wrist at ${t}`).toBeLessThan(55);
      for (const [a, b, c] of [[J.rightShoulder, J.rightElbow, J.rightWrist], [J.leftShoulder, J.leftElbow, J.leftWrist], [J.leftHip, J.leftKnee, J.leftAnkle], [J.rightHip, J.rightKnee, J.rightAnkle]]) expect(bent(s, t, a, b, c)).toBeGreaterThan(80);
    }
  });

  it('meets the ball on the middle of the face, and sends it where the face points', () => {
    const p = paddleAt(s.pose(s.hit)), ball = s.ball(s.hit)!, gap = sub(ball, p.at);
    expect(dot(gap, p.face)).toBeCloseTo(BALL + 0.007 * 0.966, 3); expect(len(sub(gap, p.face.map((v) => v * dot(gap, p.face))))).toBeLessThan(0.002);
    const v = (t: number) => sub(s.ball(t + 1)!, s.ball(t)!), kick = sub(v(s.hit + 1), v(s.hit - 3));
    expect(angle(kick, p.face)).toBeLessThan(5);
  });

  it('moves the ball without a jump, over the net and never through the paddle', () => {
    let crossed = 0;
    for (let t = 1; t < s.length; t++) {
      const a = s.ball(t - 1), b = s.ball(t); if (!a || !b) continue;
      expect(len(sub(a, b)), `at ${t}`).toBeLessThan(0.02); expect(b[1]).toBeGreaterThan(BALL - 0.001);
      if ((a[0] - s.net) * (b[0] - s.net) <= 0) { crossed++; expect(b[1] - BALL).toBeGreaterThan(NET + 0.05); }
      const p = paddleAt(s.pose(t)), d = sub(b, p.at), off = dot(d, p.face);
      if (len(sub(d, p.face.map((v) => v * off))) < 0.09) expect(Math.abs(off), `paddle at ${t}`).toBeGreaterThan(BALL);
    }
    expect(crossed).toBeGreaterThan(0);
  });

  it('ends where it starts', () => { expect(len(sub(s.pose(s.length - 1).joints, s.pose(0).joints))).toBeLessThan(0.03); });
});

const lands = (s: Sample) => { for (let t = s.hit + 100; t < s.length; t++) if (s.ball(t)![1] < BALL + 0.015) return s.ball(t)![0] - s.net; return NaN; };

it('dinks as the counter expects, softly, into the far no-volley zone', () => {
  for (const [t, up, fore] of [[0, 20, 70], [940, 0, 50], [dink.hit, 25, 80], [1360, 45, 110]]) { expect(Math.abs(swing(dink, t, J.rightShoulder, J.rightElbow) - up), `upper arm at ${t}`).toBeLessThan(5); expect(Math.abs(swing(dink, t, J.rightElbow, J.rightWrist) - fore), `forearm at ${t}`).toBeLessThan(5); }
  let best = 0; for (let t = 10; t < dink.length - 10; t += 5) if (speed(dink, t) > speed(dink, best || 10)) best = t;
  expect(Math.abs(best - dink.hit)).toBeLessThan(60);
  const knee = bent(dink, dink.hit, J.rightHip, J.rightKnee, J.rightAnkle); expect(knee).toBeGreaterThan(95); expect(knee).toBeLessThan(125);
  expect(paddleAt(dink.pose(dink.hit)).at[0]).toBeGreaterThan(0.2); expect(lands(dink)).toBeGreaterThan(0.3); expect(lands(dink)).toBeLessThan(KITCHEN);
});

it('serves by the rules: low to high, below the waist, the paddle under the wrist, past the no-volley line', () => {
  const p = paddleAt(serve.pose(serve.hit)), up = paddleAt(serve.pose(serve.hit + 5)).at[1] - paddleAt(serve.pose(serve.hit - 5)).at[1], wrist = joint(serve, serve.hit, J.rightWrist);
  expect(up).toBeGreaterThan(0.01); expect(serve.ball(serve.hit)![1]).toBeLessThan(joint(serve, serve.hit, J.rightHip)[1] + 0.1);
  // The highest point of the face, from its middle.
  const across = [p.axis[1] * p.face[2] - p.axis[2] * p.face[1], p.axis[2] * p.face[0] - p.axis[0] * p.face[2], p.axis[0] * p.face[1] - p.axis[1] * p.face[0]];
  expect(p.at[1] + Math.hypot(0.13 * p.axis[1], 0.0965 * across[1])).toBeLessThan(wrist[1]);
  expect(lands(serve)).toBeGreaterThan(KITCHEN); expect(lands(serve)).toBeLessThan(6.7);
});

it('is light, whole and held by the right hand alone', () => {
  const made = Object.values(paddle()), triangles = made.reduce((n, g) => n + g.index!.count / 3, 0);
  expect(triangles).toBeLessThan(3000); expect(pickleball().geometry.getAttribute('position').count / 3).toBeLessThan(1500);
  for (const g of made) { const on = g.getAttribute('skinIndex'), nor = g.getAttribute('normal'); for (let i = 0; i < on.count; i++) { expect(map.bones[on.getX(i)]).toBe('hand.R'); expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeGreaterThan(0.9); } }
  // A legal paddle: length and width together at most 24 inches, and no longer than 17.
  const box = new THREE.Box3(), f = made[1], axis = new THREE.Vector3(), P = f.getAttribute('position'); for (let i = 0; i < P.count; i++) box.expandByPoint(axis.fromBufferAttribute(P, i));
  expect(box.getSize(axis).length()).toBeLessThan(0.62);
});

it('shows its outside from every side', () => {
  // Seen from outside, the first surface a line meets must face the viewer.
  const { titanium, black, orange } = paddle(), at = new THREE.Vector3(), way = new THREE.Vector3(), mid = new THREE.Box3().setFromBufferAttribute(titanium.getAttribute('position') as THREE.BufferAttribute).getCenter(new THREE.Vector3());
  const meshes = [titanium, black, orange].map((g) => { const plain = new THREE.BufferGeometry(); plain.setAttribute('position', g.getAttribute('position')); plain.setIndex(g.index); return new THREE.Mesh(plain, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); }), ray = new THREE.Raycaster();
  let hits = 0, wrong = 0; const where: Record<string, number> = {};
  for (let i = 0; i < 1500; i++) {
    const y = 1 - (2 * i + 1) / 1500, r = Math.sqrt(1 - y * y), a = i * 2.39996; at.set(Math.cos(a) * r, y, Math.sin(a) * r); way.set(Math.sin(i * 1.7), Math.sin(i * 2.9), Math.sin(i * 4.3)).multiplyScalar(0.12).add(mid).sub(at.clone().add(mid)).normalize();
    ray.set(at.add(mid), way); const [first] = ray.intersectObjects(meshes); if (!first) continue;
    hits++; if (first.face!.normal.dot(way) > 0.02) { wrong++; const k = meshes.indexOf(first.object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>) + ':' + Math.floor(first.faceIndex! / 100); where[k] = (where[k] ?? 0) + 1; }
  }
  expect(hits).toBeGreaterThan(300); expect(wrong / hits, JSON.stringify(where)).toBeLessThan(0.01);
});

it.each([['figure', map], ['figure-far', light]] as const)('closes the right hand round the grip of the %s, and leaves the rest of the body alone', (name, map) => {
  const b = readFileSync(new URL(`../src/cloud/assets/${name}.bin`, import.meta.url)), bin = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, hand = map.bones.indexOf('hand.R');
  let moved = 0;
  for (const p of map.parts.filter((q) => !q.only)) {
    const g = new THREE.BufferGeometry(), a = new Int16Array(bin, p.pos, p.vertices * 4), n = new Int16Array(bin, p.nor, p.vertices * 4), pick = (v: Int16Array, k: number) => Float32Array.from({ length: p.vertices * 3 }, (_, i) => (v[Math.floor(i / 3) * 4 + (i % 3)] / 32767) * k);
    g.setAttribute('position', new THREE.BufferAttribute(pick(a, map.box), 3)); g.setAttribute('normal', new THREE.BufferAttribute(pick(n, 1), 3));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(bin, p.idx, p.vertices * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(bin, p.wgt, p.vertices * 4), 4, true));
    const c = closed(g); if (!c) continue;
    const was = g.getAttribute('position'), is = c.getAttribute('position');
    for (let i = 0; i < was.count; i++) { const d = Math.hypot(was.getX(i) - is.getX(i), was.getY(i) - is.getY(i), was.getZ(i) - is.getZ(i)); if (d < 1e-6) continue; moved++; if (g.getAttribute('skinIndex').getX(i) !== hand) expect(d).toBe(0); expect(d).toBeLessThan(0.15); }
  }
  expect(moved).toBeGreaterThan(300);
});

it('is only ever loaded on demand', () => {
  const found = execSync("grep -rnE \"from '[^']*/pickle'\" src --include=*.ts || true", { cwd: new URL('..', import.meta.url) }).toString().split('\n').filter((l) => l && !/src\/cloud\/_/.test(l));
  expect(found).toEqual([]);
});
