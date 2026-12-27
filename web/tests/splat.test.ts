import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { isPhoto, place, placeState } from '../server/place';
import { findFloor, settle } from '../src/cloud/place';
import { readPly, sortFarToNear, spread, unfilm } from '../src/cloud/splat';
import { room, ROOM } from './splat-room';

const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

describe('reading a .ply', () => {
  const cloud = readPly(room({ ...ROOM, dots: 4000 }));
  it('finds every dot and the photo it came from', () => {
    expect(cloud.count).toBe(4000);
    expect(cloud.photo).toEqual({ width: 1536, height: 1024, focal: 1100 });
    expect(cloud.rgba[3]).toBe(237); // 0.93 solid
  });
  it('keeps x, y, z, w of a turn in the right places: the thin side of a floor dot points up', () => {
    const up = new THREE.Vector3(0, -1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), ROOM.tilt); let floor = 0;
    for (let i = 0; i < cloud.count; i++) {
      const p = new THREE.Vector3().fromArray(cloud.xyz, i * 3); if (Math.abs(p.dot(up) + ROOM.eye) > 1e-3) continue;
      floor++; expect(Math.abs(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().fromArray(cloud.turn, i * 4)).dot(up))).toBeGreaterThan(0.999);
    }
    expect(floor).toBeGreaterThan(500);
  });
  it('says no to anything else', () => {
    expect(() => readPly(new TextEncoder().encode('hello').buffer as ArrayBuffer)).toThrow('not a .ply');
    expect(() => readPly(room({ ...ROOM, dots: 50 }).slice(0, 2000))).toThrow('cut off');
  });
});

it('sorts from far to near and counts what is behind the athlete', () => {
  const r = random(3), n = 20000, xyz = Float32Array.from({ length: n * 3 }, () => r() * 20 - 10), cam = new THREE.PerspectiveCamera(); cam.position.set(1, 2, 14); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const e = cam.matrixWorldInverse.elements, row = [e[2], e[6], e[10], e[14]], deep = (i: number) => -(row[0] * xyz[i * 3] + row[1] * xyz[i * 3 + 1] + row[2] * xyz[i * 3 + 2] + row[3]);
  const order = new Uint32Array(n + 500), near = sortFarToNear(xyz, row, 12, order, new Uint16Array(n));
  expect(new Set(order.slice(0, n)).size).toBe(n);
  let wrong = 0; for (let i = 1; i < n; i++) wrong = Math.max(wrong, (deep(order[i]) - deep(order[i - 1])) / deep(order[i]));
  expect(wrong).toBeLessThan(0.001); // a millimetre at one metre
  const really = Array.from({ length: n }, (_, i) => deep(i)).filter((d) => d > 12).length;
  expect(Math.abs(near - really)).toBeLessThan(10);
});

it('gives a dot the shape its own points have in the picture', () => {
  // Points thrown at random from a thin, turned dot in a turned and scaled scene, and put through three's own camera.
  const r = random(11), g = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const w = 1440, h = 900, cam = new THREE.PerspectiveCamera(32, w / h, 0.05, 60); cam.position.set(0.3, 1.2, 3); cam.lookAt(-0.4, 0.8, 0); cam.setViewOffset(w, h, 60, -25, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  const world = new THREE.Matrix4().compose(new THREE.Vector3(0.2, 0.9, 0.1), new THREE.Quaternion().setFromEuler(new THREE.Euler(2.9, 0.2, 0.1)), new THREE.Vector3(1.2, 1.2, 1.2));
  for (const [x, y, z] of [[0.8, 0.3, 0.7], [-1.1, -0.5, 1.4], [0, 0, 0.2]]) {
    const at = new THREE.Vector3(x, y, z), size = new THREE.Vector3(0.03, 0.012, 0.001), turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * 2 + 0.4, y * 3 + 0.7, z)), N = 60000, X: number[] = [], Y: number[] = [];
    for (let i = 0; i < N; i++) { const p = new THREE.Vector3(g() * size.x, g() * size.y, g() * size.z).applyQuaternion(turn).add(at).applyMatrix4(world).project(cam); X.push((p.x * w) / 2); Y.push((p.y * h) / 2); }
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / N, mx = mean(X), my = mean(Y), cov = (a: number[], ma: number, b: number[], mb: number) => a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / N;
    const eye = new THREE.Matrix4().multiplyMatrices(cam.matrixWorldInverse, world), R = new THREE.Matrix4().compose(new THREE.Vector3(), turn, size), axes = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().multiplyMatrices(eye, R));
    const ours = spread(at.clone().applyMatrix4(eye), axes, new THREE.Vector2((w / 2) * cam.projectionMatrix.elements[0], (h / 2) * cam.projectionMatrix.elements[5]));
    const seen = [cov(X, mx, X, mx), cov(X, mx, Y, my), cov(Y, my, Y, my)], big = Math.max(seen[0], seen[2]);
    ours.forEach((v, i) => expect(Math.abs(v - seen[i]) / big).toBeLessThan(0.025));
  }
});

it('undoes the film curve of the stage, so the photo keeps its colours', () => {
  // three's ACES, forward, from its shader.
  const film = (c: THREE.Color, exposure: number) => {
    const v = new THREE.Vector3(c.r, c.g, c.b).multiplyScalar(exposure / 0.6).applyMatrix3(new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777));
    const f = (x: number) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
    return new THREE.Vector3(f(v.x), f(v.y), f(v.z)).applyMatrix3(new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602));
  };
  for (const hex of ['#808080', '#1a1a1a', '#8c6644', '#6f8ca0', '#d94026', '#3a7a55', '#e8e4da']) {
    const c = new THREE.Color(hex), out = film(unfilm(c.clone(), 1.05), 1.05);
    for (const [a, b] of [[c.r, out.x], [c.g, out.y], [c.b, out.z]]) expect(Math.abs(a - b)).toBeLessThan(0.012);
  }
  const white = unfilm(new THREE.Color(1, 1, 1), 1.05);
  expect(Math.max(white.r, white.g, white.b)).toBeLessThan(3.2); // or the stage would make paper glow
});

describe('putting the athlete into the place', () => {
  it('finds the floor from a tipped camera, and is not fooled by the box, the ball or the ceiling', () => {
    for (const [eye, tilt] of [[1.3, 0.14], [0.7, 0], [1.6, 0.35], [1.1, -0.12]]) {
      const f = findFloor(readPly(room({ ...ROOM, dots: 60000, eye, tilt })));
      expect(f.sure).toBe(true); expect(Math.abs(f.eye - eye)).toBeLessThan(0.02);
      expect(f.up.angleTo(new THREE.Vector3(0, -1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt))).toBeLessThan(0.01);
    }
  });
  it('stands them upright on it, in the picture, on free floor', () => {
    const cloud = readPly(room({ ...ROOM, dots: 120000 })), s = settle(cloud, ROOM.eye), v = new THREE.Vector3(), box = new THREE.Box3();
    let floor = 0, off = 0; const near: number[] = [];
    for (let i = 0; i < cloud.count; i++) { v.fromArray(cloud.xyz, i * 3).applyMatrix4(s.matrix); if (Math.abs(v.y) < 0.02) { floor++; off += v.y; } if (v.y > 0.1 && v.y < 1.9 && Math.hypot(v.x, v.z) < 0.9) near.push(i); box.expandByPoint(v); }
    expect(floor).toBeGreaterThan(20000); expect(Math.abs(off / floor)).toBeLessThan(0.004);
    expect(near.length).toBe(0); // nothing stands where they jump
    expect(box.min.y).toBeGreaterThan(-0.05); expect(box.max.y).toBeCloseTo(2.9, 1);
    expect(s.free).toBeGreaterThan(0.9);
    const back = s.matrix.clone().invert();
    for (const y of [0, 2.2]) { const p = new THREE.Vector3(0, y, 0).applyMatrix4(back); expect(p.z).toBeGreaterThan(1.5); expect(Math.abs(p.y / p.z)).toBeLessThan(s.half.y); }
    expect(new THREE.Vector3(0, 0, 0).applyMatrix4(s.matrix).distanceTo(s.eye)).toBeLessThan(1e-6);
  });
  it('makes do with a level camera when there is no floor to see', () => {
    const c = readPly(room({ ...ROOM, dots: 3000 })); for (let i = 0; i < c.count; i++) { c.xyz[i * 3] = Math.sin(i * 12.9) * 3; c.xyz[i * 3 + 1] = Math.sin(i * 78.2) * 2; c.xyz[i * 3 + 2] = 3 + Math.sin(i * 37.7) * 2; }
    const f = findFloor(c); expect(f.eye).toBeGreaterThan(0.2); expect(f.up.y).toBeLessThan(-0.7);
  });
});

describe('the server side', () => {
  it('takes photos and nothing else', async () => {
    const jpg = Buffer.alloc(2000); jpg.set([0xff, 0xd8, 0xff]);
    expect(isPhoto(jpg)).toBe(true); expect(isPhoto(Buffer.alloc(2000))).toBe(false); expect(isPhoto(Buffer.from('GIF89a'))).toBe(false);
    await expect(place(Buffer.alloc(2000), AbortSignal.timeout(1000))).rejects.toThrow('bad-request');
  });
  // Heavy: needs the model on this Mac. PHOTO=room.jpg OUT=room.ply npx vitest run tests/splat.test.ts
  it.runIf(process.env.PHOTO)('makes a place from a real photo', async () => {
    expect(placeState()).toBe('ready');
    const t = Date.now(), b = await place(readFileSync(process.env.PHOTO!), AbortSignal.timeout(300_000)), s = (Date.now() - t) / 1000;
    if (process.env.OUT) writeFileSync(process.env.OUT, b);
    const c = readPly(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), a = settle(c);
    console.log(`${s.toFixed(1)} s, ${(b.length / 1e6).toFixed(0)} MB, ${c.count} dots, SHARP says the camera is ${a.floor.eye.toFixed(2)} m up, floor found: ${a.floor.sure}`);
    expect(c.count).toBeGreaterThan(300_000); expect(c.photo).not.toBeNull();
  }, 320_000);
});
