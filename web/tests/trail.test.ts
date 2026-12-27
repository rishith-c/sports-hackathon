import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cast } from '../src/cloud/scene';
import { Trail, type TrailStep } from '../src/cloud/trail';
import { hop, standing, times } from '../src/cloud/trail-body';
import { layout, lens, names, picture, solve, STEP, TOP } from '../src/cloud/trail-shot';
import { boardUnder, follow, LINE, runway } from '../src/cloud/trail-runway';
import { J, type PoseFrame } from '../src/types';

// The plates are the path of the dark gym. The files ask for the look when they are loaded.
vi.hoisted(() => { (globalThis as Record<string, unknown>).document = { documentElement: { dataset: { look: 'dark' } } }; });

const W = 1440, H = 900, free = { left: 652, right: 24, top: 96, bottom: 24 };
const steps = (n: number, cur: number, id = 's'): TrailStep[] => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, status: i < cur ? 'done' : i === cur ? 'open' : 'locked', stars: i < cur ? 3 : 0, current: i === cur, test: i === n - 1 }));
const joint = (j: number[], i: number) => new THREE.Vector3(j[i * 3], j[i * 3 + 1], j[i * 3 + 2]);

describe('the painted runway of the white studio', () => {
  it('shows him large in the middle, with every next board in the picture', () => {
    for (const n of [3, 6, 8]) { const { spots } = runway(n);
      for (const on of spots.keys()) {
        const { see } = lens(follow(spots[on]), W, H), feet = see(spots[on].x, 0, spots[on].z), head = see(spots[on].x, 1.8, spots[on].z);
        expect(feet.x).toBeCloseTo(W / 2); expect(feet.y / H).toBeCloseTo(0.66, 1); expect(head.y / H).toBeCloseTo(0.14, 1);
        for (let i = on + 1; i < Math.min(n, on + 6); i++) { const b = see(LINE.x, 0, LINE.first - i); expect(b.x).toBeGreaterThan(W / 2); expect(b.x).toBeLessThan(W - 40); expect(b.y).toBeLessThan(feet.y); }
      }
    }
  });
  it('keeps his feet over a tall caption, and his head where it is', () => {
    const { spots } = runway(6);
    for (const bottom of [0, 200, 290, 340, 400, 480]) {
      const { see } = lens(follow(spots[2], bottom / H), W, H), feet = see(spots[2].x, 0, spots[2].z), head = see(spots[2].x, 1.8, spots[2].z);
      expect(feet.x).toBeCloseTo(W / 2); expect(feet.y).toBeLessThan(Math.min(0.66 * H, H - bottom) + 12); expect(Math.abs(head.y / H - 0.14)).toBeLessThan(0.03);
    }
  });
  it('knows which board is under the pointer', () => {
    expect(boardUnder(LINE.x, LINE.first - 2, 6)).toBe(2); expect(boardUnder(LINE.x, LINE.first - 2.5, 6)).toBe(-1); expect(boardUnder(LINE.x + 1, LINE.first - 2, 6)).toBe(-1); expect(boardUnder(LINE.x, LINE.first - 6, 6)).toBe(-1);
  });
});

describe('where the plates lie', () => {
  it.each([3, 4, 5, 6, 7, 8])('%i plates stay in the gym, a jump apart', (n) => {
    const { spots, marks } = layout(n);
    expect(spots).toHaveLength(n);
    for (const p of spots) { expect(Math.abs(p.z)).toBeLessThan(5.2); expect(p.x).toBeGreaterThan(-4.6); expect(p.x).toBeLessThan(5.2); }
    for (let i = 1; i < n; i++) expect(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z)).toBeGreaterThan(STEP - 0.01);
    expect(marks[0].s).toBe(0); expect(marks.at(-1)!.s).toBe(n - 1);
  });
});

describe('the picture', () => {
  for (const n of [3, 4, 5, 6]) for (let on = 0; on < n; on++) it(`shows plate ${on + 1} of ${n} with all the others`, () => {
    const { spots } = layout(n), seen = picture(solve(spots, on, W, H, free).eye, spots, on, W, H);
    expect((seen.feet.y - seen.head.y) / H).toBeGreaterThan(0.4);
    expect(seen.head.y).toBeGreaterThan(free.top - 20);
    for (const p of seen.plates) { expect(p.x - p.rx).toBeGreaterThan(free.left - 12); expect(p.x + p.rx).toBeLessThan(W); expect(p.y + p.ry).toBeLessThan(H - 30); }
    // He never hides more than half of a plate behind him.
    seen.plates.forEach((p, i) => { if (i !== on && p.y < seen.feet.y && p.y > seen.head.y) expect(0.2 * seen.feet.s - Math.abs(p.x - seen.feet.x)).toBeLessThan(0); });
    for (const m of names(seen, on, free.left, W - free.right)) expect(m.y + m.high).toBeLessThan(H + 2);
  });
});

describe('the jump', () => {
  const far = STEP, m = times(far);
  it('starts and ends standing, one plate further', () => {
    const a = hop(0, far), b = hop(m.end, far);
    expect(joint(a, J.leftFoot).distanceTo(joint(standing(), J.leftFoot))).toBeLessThan(0.01);
    expect(joint(b, J.leftFoot).x).toBeCloseTo(far, 1); expect(joint(b, J.leftFoot).y).toBeCloseTo(0, 2);
  });
  it('dips, leaves the floor with both feet and lands on both', () => {
    const hip = (t: number) => joint(hop(t, far), J.leftHip).y, toe = (t: number, i: number) => joint(hop(t, far), i).y;
    expect(hip(m.dip)).toBeLessThan(hip(0) - 0.2);
    for (const i of [J.leftFoot, J.rightFoot]) { expect(toe(m.off - 0.1, i)).toBeLessThan(0.03); expect(toe((m.off + m.land) / 2, i)).toBeGreaterThan(0.25); expect(toe(m.land + 0.15, i)).toBeLessThan(0.06); }
  });
  it('keeps the length of every bone', () => {
    const rest = standing();
    for (let t = 0; t <= m.end; t += 0.04) for (const [a, b] of [[J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.leftShoulder, J.leftElbow], [J.leftElbow, J.leftWrist], [J.rightKnee, J.rightAnkle]]) {
      expect(joint(hop(t, far), a).distanceTo(joint(hop(t, far), b)), `${a} to ${b} at ${t}`).toBeCloseTo(joint(rest, a).distanceTo(joint(rest, b)), 1);
    }
  });
});

describe('the path on the dark gym stage', () => {
  let heard: Record<string, (e: unknown) => void>, posed: PoseFrame | null, cast: Cast;
  beforeEach(() => {
    heard = {}; posed = null;
    vi.stubGlobal('Element', class {});
    for (const [name, on] of [['addEventListener', true], ['removeEventListener', false]] as const) vi.stubGlobal(name, (k: string, f: (e: unknown) => void) => { if (on) heard[k] = f; else delete heard[k]; });
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });
    const host = { clientWidth: W, clientHeight: H, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) } as unknown as HTMLElement;
    cast = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(30, W / H, 0.05, 60), hero: { group: new THREE.Group() } as Cast['hero'], host, live: null, pose: (f: PoseFrame) => { posed = f; } } as Partial<Cast> as Cast;
  });
  afterEach(() => vi.unstubAllGlobals());
  /** Runs the stage's own loop, with the same camera. */
  const run = (t: Trail, seconds: number) => {
    for (let s = 0; s < seconds; s += 1 / 60) {
      const shot = t.frame(1 / 60, cast), eye = lens([shot.at.x, shot.at.y, shot.at.z, shot.yaw, shot.rise, shot.tall], W, H);
      cast.camera.fov = eye.fov; cast.camera.position.set(eye.eye.x, eye.eye.y, eye.eye.z); cast.camera.lookAt(shot.at); cast.camera.updateProjectionMatrix(); cast.camera.updateMatrixWorld();
    }
  };
  const start = (n: number, cur: number) => { const picked: string[] = [], t = new Trail({ pick: (id) => picked.push(id) }); Object.assign(t.free, free); t.set(steps(n, cur)); t.enter(cast); run(t, 3); return { t, picked }; };
  const middle = () => { const p = joint(posed!.joints, J.leftHip).lerp(joint(posed!.joints, J.rightHip), 0.5); return p.applyQuaternion(cast.hero.group.quaternion.setFromEuler(cast.hero.group.rotation)).add(cast.hero.group.position); };
  const click = (x: number, y: number) => heard.click({ clientX: x, clientY: y, target: null });

  it('stands on the current plate and jumps to the next one', () => {
    const { t } = start(6, 2), { spots } = layout(6);
    expect(Math.hypot(middle().x - spots[2].x, middle().z - spots[2].z)).toBeLessThan(0.2);
    expect(cast.hero.group.position.y).toBe(TOP);
    t.set(steps(6, 3)); let top = 0;
    for (let i = 0; i < 80; i++) { run(t, 0.05); top = Math.max(top, Math.min(joint(posed!.joints, J.leftFoot).y, joint(posed!.joints, J.rightFoot).y)); }
    run(t, 1);
    expect(top).toBeGreaterThan(0.25);
    expect(Math.hypot(middle().x - spots[3].x, middle().z - spots[3].z)).toBeLessThan(0.2);
  });
  it('plays the jump after coming back from a lesson', () => {
    const { t } = start(6, 0), { spots } = layout(6);
    t.leave(cast); expect(Object.keys(heard)).toHaveLength(0);
    t.set(steps(6, 1)); t.enter(cast); run(t, 0.5);
    expect(Math.hypot(middle().x - spots[0].x, middle().z - spots[0].z)).toBeLessThan(0.2);
    run(t, 5); expect(Math.hypot(middle().x - spots[1].x, middle().z - spots[1].z)).toBeLessThan(0.2);
  });
  it('gives every name a place under its plate', () => {
    const { t } = start(6, 2), l = t.labels();
    expect(l.map((x) => x.id)).toEqual(steps(6, 2).map((s) => s.id));
    for (const x of l) { expect(x.front).toBe(true); expect(x.x).toBeGreaterThan(free.left); expect(x.x).toBeLessThan(W); expect(x.y).toBeLessThan(H); expect(x.size).toBeGreaterThan(0.7); }
  });
  it('picks an open plate, never a locked one', () => {
    const { t, picked } = start(6, 2), l = t.labels();
    click(l[0].x, l[0].y - 22); expect(picked).toEqual(['s0']);
    click(l[5].x, l[5].y - 14); expect(picked).toEqual(['s0']);
  });
  it('is never quite still at rest', () => {
    const { t } = start(4, 1), a = posed!.joints; run(t, 1.2);
    expect(joint(a, J.leftShoulder).distanceTo(joint(posed!.joints, J.leftShoulder))).toBeGreaterThan(0.002);
  });
  it('mirrors the player when the camera sees one', () => {
    const { t } = start(4, 1), j = standing(); j[J.rightWrist * 3 + 1] = 2;
    cast.live = { t: 0, joints: j, footHeight: 0 }; run(t, 1);
    expect(joint(posed!.joints, J.leftWrist).y).toBeCloseTo(2, 1);
  });
});
