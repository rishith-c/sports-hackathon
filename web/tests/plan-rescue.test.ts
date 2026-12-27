import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { Cast } from '../src/cloud/scene';
import { lens } from '../src/cloud/trail-shot';
import { PlanWorld } from '../src/ui/plan-world';
import { J, type PoseFrame } from '../src/types';
import { Session } from '../src/app/session';
import { savedPath } from '../src/goal';
import { newProgress } from '../src/learn';
import { dayPlan, startDays, tickWarmUp } from '../src/learn/days';
import { nextAction } from '../src/ui/plan';

afterEach(() => vi.unstubAllGlobals());

/** Project the actual animated hands, head and feet, not a standing placeholder. */
it.each([
  [1440, 900, 335], [1280, 720, 305], [1024, 600, 297], [945, 510, 235],
])('keeps the Day 1 demonstration above the caption at %ix%i', (width, height, bottom) => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('addEventListener', () => {});
  const ctx = new Proxy({}, { get: () => () => {} });
  vi.stubGlobal('document', { addEventListener() {}, createElement: () => ({ getContext: () => ctx }) });
  const group = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  let frame!: PoseFrame;
  const cast = { hero: { group }, camera, scene: new THREE.Scene(), host: { clientWidth: width, clientHeight: height },
    pose: (f: PoseFrame) => { frame = f; } } as unknown as Cast;
  const world = new PlanWorld();
  world.enter(cast);
  world.free = { left: 40, right: 40, top: 84, bottom };
  world.set([{ n: 1, done: false, rest: false }], 1);
  for (const exercise of ['highjump','broadjump'] as const) {
    world.show(exercise);
    let top = Infinity, low = -Infinity;
    for (let i = 0; i < 130; i++) {
      const s = world.frame(1 / 30, cast);
      const eye = lens([s.at.x,s.at.y,s.at.z,s.yaw,s.rise,s.tall], width, height);
      camera.position.copy(eye.eye);
      for (const j of [J.nose, J.leftIndex, J.rightIndex, J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel]) {
        const p = new THREE.Vector3().fromArray(frame.joints, j * 3).applyEuler(group.rotation).add(group.position);
        const y = eye.see(p.x,p.y,p.z).y;
        top = Math.min(top, y);
        low = Math.max(low, y);
      }
    }
    expect.soft(top, exercise + ' hand').toBeGreaterThan(78);
    expect.soft(low, exercise + ' foot').toBeLessThan(height - bottom + 16);
  }
});

it.each(['jump further', 'jump higher', 'improve my push-ups'])('names the first measured lesson for %s, and opens it after the warm-up', goal => {
  const now = new Date(2026, 11, 27, 12);
  const path = savedPath(goal);
  const initial = startDays(newProgress(), path, now);
  const plan = dayPlan(path, initial, now);
  expect(plan.today.step?.kind).toBe('warmup');
  const progress = tickWarmUp(initial, plan, now);
  const next = dayPlan(path, progress, now);
  expect(next.today.step?.lesson).toBeTruthy();
  expect(nextAction(plan)).toContain(next.today.step!.name);
  expect(nextAction(next)).toBe('');
  expect(progress.xp).toBe(initial.xp);
  const session = new Session({ progress, lessons: path.lessons, save: () => true, today: () => now });
  session.choose(next.today.step!.lesson!);
  expect(session.state).toMatchObject({ phase: 'lesson', lesson: { id: next.today.step!.lesson } });
  session.start();
  expect(session.state).toMatchObject({ phase: 'getReady', reps: [] });
});
