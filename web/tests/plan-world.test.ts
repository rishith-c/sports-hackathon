import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Cast } from '../src/cloud/scene';
import { LINE } from '../src/cloud/trail-runway';
import { lens } from '../src/cloud/trail-shot';
import { J, type PoseFrame } from '../src/types';
import { PlanWorld } from '../src/ui/plan-world';

let posed: PoseFrame | null, cast: Cast, W = 1440, H = 900, calm = false;
const joint = (j: number[], i: number) => new THREE.Vector3(j[i * 3], j[i * 3 + 1], j[i * 3 + 2]);
const days = (done: number) => Array.from({ length: 14 }, (_, i) => ({ n: i + 1, done: i < done, rest: i % 4 === 3 }));
/** Where a day lies on the runway, from day 1 at 3.2 m in steps of half a metre, and he stands a quarter in front of it. */
const stands = (n: number) => 3.2 - (n - 1) * 0.5 + 0.25;

beforeEach(() => {
  posed = null; W = 1440; H = 900; calm = false;
  const g = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('Element', class {}); vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: calm }));
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, createElement: () => ({ getContext: () => g }) });
  const host = { get clientWidth() { return W; }, get clientHeight() { return H; }, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) } as unknown as HTMLElement;
  cast = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(30, W / H, 0.05, 60), hero: { group: new THREE.Group() } as Cast['hero'], host, live: null, pose: (f: PoseFrame) => { posed = f; } } as Partial<Cast> as Cast;
});
afterEach(() => vi.unstubAllGlobals());
function run(v: PlanWorld, seconds: number) {
  let see!: ReturnType<typeof lens>['see'];
  for (let s = 0; s < seconds; s += 1 / 60) {
    const shot = v.frame(1 / 60, cast), eye = lens([shot.at.x, shot.at.y, shot.at.z, shot.yaw, shot.rise, shot.tall], W, H); see = eye.see;
    cast.camera.fov = eye.fov; cast.camera.aspect = W / H; cast.camera.position.set(eye.eye.x, eye.eye.y, eye.eye.z); cast.camera.lookAt(shot.at); cast.camera.updateProjectionMatrix(); cast.camera.updateMatrixWorld();
  }
  return see;
}
const open = (today: number, wide = false, bottom = 270) => { const v = new PlanWorld(); v.wide = wide; Object.assign(v.free, { left: 40, right: 40, top: 84, bottom }); v.set(days(today - 1), today); v.enter(cast); return { v, see: run(v, 3) }; };
const hips = () => joint(posed!.joints, J.leftHip).lerp(joint(posed!.joints, J.rightHip), 0.5).applyQuaternion(cast.hero.group.quaternion.setFromEuler(cast.hero.group.rotation)).add(cast.hero.group.position);

it('stands at today, on the first day, in the middle and past the last one', () => {
  for (const n of [1, 6, 14, 15]) { open(n); expect(Math.hypot(hips().x - LINE.x, hips().z - stands(n))).toBeLessThan(0.2); }
});
it('keeps his feet over the caption and his head in the picture, in both sizes', () => {
  for (const [w, h, bottoms] of [[1440, 900, [240, 290, 340, 400, 480]], [1280, 720, [220, 270, 294, 330]]] as const) for (const bottom of bottoms) {
    W = w; H = h; const { see } = open(6, false, bottom), feet = see(LINE.x, 0, stands(6)), head = see(LINE.x, 1.8, stands(6));
    expect(feet.x, `${w} ${bottom}`).toBeCloseTo(W / 2, -1); expect(feet.y, `feet ${w} ${bottom}`).toBeLessThan(H - bottom + 14);
    expect(head.y, `head ${w} ${bottom}`).toBeGreaterThan(74); expect(head.y / H, `head ${w} ${bottom}`).toBeLessThan(0.2);
  }
});
it('jumps on to the next day, and lands when the words of the day done moment change (LAND in daydone.ts)', async () => {
  const { v } = open(6); let landed = 0, clock = 0, top = 0; v.set(days(6), 7); v.stand(6);
  void v.next(7).then(() => { landed = clock; });
  for (; clock < 3; clock += 0.05) { run(v, 0.05); await Promise.resolve(); await Promise.resolve(); top = Math.max(top, Math.min(joint(posed!.joints, J.leftFoot).y, joint(posed!.joints, J.rightFoot).y)); }
  expect(landed).toBeGreaterThan(1.95); expect(landed).toBeLessThan(2.12); expect(top).toBeGreaterThan(0.2);
  expect(Math.hypot(hips().x - LINE.x, hips().z - stands(7))).toBeLessThan(0.2);
});
it('a skip puts him on the next day at once, and so does reduced motion', async () => {
  const { v } = open(6); const gone = v.next(7); run(v, 0.4); v.finish(); await gone; run(v, 0.1);
  expect(Math.abs(hips().z - stands(7))).toBeLessThan(0.2);
  calm = true; await v.next(8); run(v, 0.1); expect(Math.abs(hips().z - stands(8))).toBeLessThan(0.2);
});
it('gives every day and the goal a place beside the runway, right of the words', () => {
  for (const [w, h] of [[1440, 900], [1280, 720]]) {
    W = w; H = h; const { v } = open(6, true, 0), all = v.labels();
    expect(all.map((l) => l.n)).toEqual([...Array.from({ length: 14 }, (_, i) => i + 1), 0]);
    for (const l of all) { expect(l.front, `${w} day ${l.n}`).toBe(true); expect(l.x).toBeGreaterThan(520); expect(l.x).toBeLessThan(W - 90); expect(l.y).toBeGreaterThan(90); expect(l.y).toBeLessThan(H - 20); }
  }
});
it('leaves nothing on the stage', () => { const { v } = open(3), before = cast.scene.children.length; v.leave(cast); expect(cast.scene.children.length).toBe(before - 1); expect(v.labels()).toEqual([]); });
