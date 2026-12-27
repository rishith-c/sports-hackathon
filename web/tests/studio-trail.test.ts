import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cast } from '../src/cloud/scene';
import { Trail, type TrailStep } from '../src/cloud/trail';
import { boardUnder, LINE, runway } from '../src/cloud/trail-runway';
import { lens } from '../src/cloud/trail-shot';
import { J } from '../src/types';

const steps = (current: number): TrailStep[] => Array.from({ length: 6 }, (_, i) => ({
  id: 'step-' + i, status: i < current ? 'done' : i === current ? 'open' : 'locked',
  stars: i < current ? 3 : 0, current: i === current, test: i === 5,
}));

// Run the real studio, camera, poses and pointer hit tests. Only the drawing
// surface for the painted numbers and the browser's event listeners are stubs.
function studio(width: number, height: number) {
  const paint = {
    fillRect() {}, fillText: vi.fn(), beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  };
  vi.stubGlobal('document', {
    documentElement: { dataset: {} },
    createElement(tag: string) {
      expect(tag).toBe('canvas');
      return { getContext: () => paint };
    },
    addEventListener() {}, removeEventListener() {},
  });
  vi.stubGlobal('Element', class {});
  const events = new EventTarget();
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));

  const camera = new THREE.PerspectiveCamera(30, width / height, 0.05, 60);
  const group = new THREE.Group(), scene = new THREE.Scene(), pick = vi.fn();
  const host = { clientWidth: width, clientHeight: height, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  let highest = 0;
  const cast = {
    scene, camera, host: host as unknown as HTMLElement, hero: { group } as Cast['hero'], live: null,
    pose(f) { highest = Math.max(highest, Math.min(f.joints[J.leftFoot * 3 + 1], f.joints[J.rightFoot * 3 + 1])); },
  } as Cast;
  const trail = new Trail({ pick });
  trail.set(steps(2));
  trail.enter(cast);

  function run(seconds: number) {
    for (let i = 0; i < seconds * 60; i++) {
      const s = trail.frame(1 / 60, cast);
      const eye = lens([s.at.x, s.at.y, s.at.z, s.yaw, s.rise, s.tall], width, height);
      camera.fov = eye.fov;
      camera.position.set(eye.eye.x, eye.eye.y, eye.eye.z);
      camera.lookAt(s.at);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    return highest;
  }
  function click(i: number) {
    const point = new THREE.Vector3(LINE.x, 0, LINE.first - i).project(camera);
    expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(1);
    events.dispatchEvent(Object.assign(new Event('click'), {
      clientX: (point.x + 1) * width / 2, clientY: (1 - point.y) * height / 2,
    }));
  }
  run(3);
  return { camera, group, scene, paint, pick, trail, click, run, leave: () => trail.leave(cast) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the default white studio runway', () => {
  it('spreads each step one metre apart and keeps taps between boards inactive', () => {
    const { spots } = runway(8);
    expect(spots).toHaveLength(8);
    spots.forEach((spot, i) => {
      expect(spot.z).toBeCloseTo(spots[0].z - i);
      expect(boardUnder(spot.x, spot.z - LINE.behind, spots.length)).toBe(i);
      expect(boardUnder(spot.x, spot.z - LINE.behind - 0.5, spots.length)).toBe(-1);
    });
    expect(boardUnder(LINE.x + LINE.half + 1, LINE.first, spots.length)).toBe(-1);
    expect(boardUnder(LINE.x, LINE.first - spots.length, spots.length)).toBe(-1);
  });

  it.each([[1440, 900], [1280, 720]])('places the athlete, labels and clickable boards at %i × %i', (width, height) => {
    const s = studio(width, height);
    expect(s.paint.fillText.mock.calls.map(([n]) => n)).toContain('6');
    expect(s.group.position.y).toBe(0);
    const labels = s.trail.labels();
    expect(labels.map(l => l.id)).toEqual(steps(2).map(step => step.id));
    expect(labels[2].front).toBe(true);
    expect(labels[2].x).toBeGreaterThan(0);
    expect(labels[2].x).toBeLessThan(width);
    expect(labels[2].y).toBeGreaterThan(0);
    expect(labels[2].y).toBeLessThan(height);
    s.click(1);
    s.click(2);
    s.click(3);
    expect(s.pick.mock.calls).toEqual([['step-1'], ['step-2']]);
    s.leave();
    expect(s.scene.children).toHaveLength(0);
    s.click(2);
    expect(s.pick).toHaveBeenCalledTimes(2);
  });

  it('takes off and lands one board ahead while the camera follows', () => {
    const s = studio(1440, 900);
    const start = s.group.position.clone(), camera = s.camera.position.clone();
    expect(Math.abs(start.z - runway(6).spots[2].z)).toBeLessThan(0.2);
    s.trail.set(steps(3));
    expect(s.run(5)).toBeGreaterThan(0.25);
    expect(s.group.position.z).toBeCloseTo(start.z - 1, 2);
    expect(s.camera.position.z).toBeCloseTo(camera.z - 1, 2);
    expect(s.group.position.y).toBe(0);
    s.leave();
  });
});
