import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_JUMPS } from '../src/fixtures';
import { madeUpJump } from '../src/cloud/moves';
import type { Cast, View } from '../src/cloud/scene';
import { clock, LONG, looks, SHORT, Sweep, words } from '../src/cloud/sweep';
import { sweepFirst } from '../src/cloud/sweep-first';
import { LOOKS, type LinePass } from '../src/cloud/sweep-looks';
import { fitEye, moment, onto, project, type Eye } from '../src/cloud/sweep-camera';
import type { PoseFrame } from '../src/types';

const ASPECT = 16 / 9, jump = madeUpJump('broadjump', FAKE_JUMPS[0]);
/** The made-up jump as a phone at this place would film it. The noise is in picture heights. */
function filmed(eye: Eye, noise = 0): PoseFrame[] {
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  return jump.frames.map((f) => ({ ...f, picture: Array.from({ length: 33 }, (_, i) => { const [x, y] = project(eye, [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]]); return [x + rnd(), y + rnd(), 1]; }).flat() }));
}
const eye: Eye = { at: [1, 1.15, 4.4], yaw: 0.12, pitch: -0.05, roll: 0.01, lens: 1.5, aspect: ASPECT };
const miss = (e: Eye, f: PoseFrame) => Math.max(...Array.from({ length: 33 }, (_, i) => { const [x, y] = project(e, [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]]); return Math.hypot(x - f.picture![i * 3], y - f.picture![i * 3 + 1]); }));

it('finds where the phone stood, also with a trembling tracker', () => {
  const clean = fitEye(filmed(eye), ASPECT)!, rough = fitEye(filmed(eye, 0.008), ASPECT)!;
  expect(clean.miss).toBeLessThan(0.002);
  expect(rough.miss).toBeLessThan(0.009);
  expect(Math.hypot(...rough.eye.at.map((v, i) => v - eye.at[i]))).toBeLessThan(0.6);
});

it('lays every joint over its point in the film', () => {
  const frames = filmed(eye, 0.01), { eye: found } = fitEye(frames, ASPECT)!;
  for (const f of frames) expect(miss(found, onto(found, f))).toBeLessThan(1e-9);
});

it('says nothing without tracked points', () => { expect(fitEye(jump.frames, ASPECT)).toBeNull(); });

it('goes through the frames in a curve and stops at both ends', () => {
  const [a, b] = [jump.frames[10], jump.frames.at(-1)!], m = moment(jump.frames, a.t);
  expect(Math.max(...m.joints.map((v, i) => Math.abs(v - a.joints[i])))).toBeLessThan(0.01);
  expect(moment(jump.frames, b.t + 5000).t).toBe(b.t);
});

it('never stands still or goes back, and lands when it should', () => {
  for (const long of [false, true]) {
    const t = clock(jump, long), end = (long ? LONG : SHORT).end;
    for (let s = 0.02; s < end; s += 0.02) expect(t(s)).toBeGreaterThan(t(s - 0.02));
    const down = (long ? LONG : SHORT).lines.find((l) => l.to === 'mark')!.at;
    expect(t(down)).toBeLessThanOrEqual(jump.land + 1); expect(t(down + 0.8)).toBeGreaterThan(jump.land);
  }
});

it('runs one line at a time, from left to right, with a clean picture between two', () => {
  for (const p of [SHORT, LONG]) {
    p.lines.forEach((l, i) => { expect(looks(p, l.at)).toMatchObject({ now: l.to, line: 0 }); expect(looks(p, l.at + p.line + 0.01).line).toBeNull(); if (i) expect(l.at - p.lines[i - 1].at - p.line).toBeGreaterThan(0.75); });
    expect(looks(p, 0)).toMatchObject({ now: 'film', line: null });
  }
});

it('leaves the number to the page, and a made-up jump says so in every look', () => { expect(words('mark')).toBeNull(); expect(words('film')).toBe('Your film'); for (const l of LOOKS) expect(words(l, true)).toBe('A made-up jump'); });

it('can be made from a jump in either direction', () => {
  const frames = filmed(eye), o = { exercise: 'broadjump' as const, takeoff: jump.takeoff, top: jump.top, land: jump.land, aspect: ASPECT, cm: 200, pictures: [] };
  const back = frames.map((f) => ({ ...f, joints: f.joints.map((v, i) => (i % 3 ? v : -v)), picture: f.picture!.map((v, i) => (i % 3 ? v : ASPECT - v)) }));
  for (const f of [frames, back]) expect(new Sweep({ ...o, frames: f }).fit!.miss).toBeLessThan(0.004);
});

/** The parts of the stage that the sweep touches, without a graphics chip. */
function court() {
  const scene = new THREE.Scene(), group = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), room = new THREE.Group(), hidden = new THREE.Group();
  const lamps = [new THREE.DirectionalLight('#fff', 3), new THREE.DirectionalLight('#fff', 2), new THREE.DirectionalLight('#fff', 1)]; lamps[0].castShadow = true;
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShadowMaterial()); hidden.visible = false; group.add(body); scene.add(room, hidden, shade, group, ...lamps); scene.onBeforeRender = () => {};
  let fails = false; const drawn = { n: 0 }, target = new THREE.WebGLRenderTarget(1440, 900);
  const renderer = { autoClear: true, shadowMap: { autoUpdate: true, needsUpdate: false }, toneMappingExposure: 1, setRenderTarget() {}, clear() {}, initTexture() {}, render() { drawn.n++; if (fails) throw new Error('the graphics chip is gone'); } };
  const passes = [{}, { render() {} }, {}], composer = { passes, render() { for (let i = 0; i < 3; i++) (this.passes[i] as { render?: (...a: unknown[]) => void }).render?.(renderer, target, target); } }; // reads its list anew for each pass, as the real one does
  const c = { scene, camera: new THREE.PerspectiveCamera(), hero: { group, pose() {} }, host: { clientWidth: 1440, clientHeight: 900, append() {} }, live: null, pose() {}, renderer, composer } as unknown as Cast;
  let view: View | null = null;
  const show = (v: View | null) => { view?.leave?.(c); view = v; v?.enter?.(c); };
  const state = () => JSON.stringify([scene.children.map((o) => [o.uuid, o.visible]), lamps.map((l) => l.intensity), scene.environmentIntensity, (body.material as THREE.Material).uuid, group.position.toArray(), group.visible, renderer.autoClear, renderer.shadowMap.autoUpdate]);
  const before = state(), ready = scene.onBeforeRender;
  return { show, drawn, body, composer, frame(dt = 1 / 60) { view?.frame(dt, c); composer.render(); }, break() { fails = true; }, get view() { return view; }, same() { expect(state()).toBe(before); expect(composer.passes).toBe(passes); expect(scene.onBeforeRender).toBe(ready); } };
}
const measured = { ...jump, rep: { ...jump.rep, distanceCm: 203 } }, normal: View = { frame: () => ({ at: new THREE.Vector3(), yaw: 0, rise: 0, tall: 2, wide: 1 }) };

describe('before the normal replay', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  /** Runs the made-up jump until this second of the sweep. */
  async function run(to: number) {
    const s = court(), next = vi.fn(() => s.show(normal)), heard: string[] = [], said: (string | null)[] = [], lead = sweepFirst(s, measured, null, next, { madeUp: true, moment: (m) => heard.push(m), onWords: (t) => said.push(t) });
    await vi.waitFor(() => expect(s.view).toBeInstanceOf(Sweep));
    for (let i = 0; i < 900 && s.view instanceof Sweep && s.view.time < to; i++) { s.frame(); await vi.advanceTimersByTimeAsync(1); }
    return { s, next, heard, said, lead };
  }

  it('plays to the end, tells its moments once, and the replay follows', async () => {
    const { s, next, heard, said } = await run(99);
    expect(next).toHaveBeenCalledTimes(1); expect(s.view).toBe(normal);
    expect(heard).toEqual(['line', 'takeoff', 'top', 'line', 'land']); s.same();
    expect(said).toEqual(['A made-up jump', null]);
  });

  it('can be skipped in every look, and the stage is as it was', async () => {
    for (const at of [0, 0.3, 0.7, 1.5, 2.3, 3.2]) {
      const { s, next, said, lead } = await run(at);
      lead.stop(); const told = said.length; s.show(normal); await vi.advanceTimersByTimeAsync(20_000);
      expect(next).not.toHaveBeenCalled(); expect(said.length).toBe(told); s.same();
    }
  });

  it('gives the athlete back his own materials after each picture, so that he can be dressed meanwhile', async () => {
    const { s } = await run(0.2), other = new THREE.MeshStandardMaterial(); expect((s.body.material as THREE.Material).type).toBe('MeshStandardMaterial');
    s.body.material = other; s.frame(); expect(s.body.material).toBe(other); s.show(normal); expect(s.body.material).toBe(other);
  });

  it('gives the film its own colours, and the room the colours of the stage as soon as the film is gone', () => {
    const s = court(), sweep = new Sweep({ exercise: 'broadjump', takeoff: jump.takeoff, top: jump.top, land: jump.land, aspect: ASPECT, cm: 203, frames: filmed(eye), pictures: jump.frames.map((f) => ({ t: f.t, image: {} as HTMLImageElement })) }), sides = () => (s.composer.passes[2] as unknown as LinePass).u.film.value.toArray();
    s.show(sweep); for (let i = 0; i < 400 && !sweep.ready; i++) s.frame();
    const at = (t: number) => { sweep.held = t; s.frame(); return sides(); };
    expect([at(0.2), at(0.7), at(1.5), at(3)]).toEqual([[1, 1], [0, 1], [0, 0], [0, 0]]); s.show(normal); s.same();
  });

  it('goes on to the replay when drawing fails in the middle', async () => {
    for (const at of [0, 0.3, 0.8, 2.3]) {
      const { s, next } = await run(at);
      s.break(); s.frame(); await vi.advanceTimersByTimeAsync(20);
      expect(next).toHaveBeenCalledTimes(1); expect(s.view).toBe(normal); s.same();
    }
  });

  it('leaves the sweep out for a player who wants less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true })); const s = court(), next = vi.fn(); sweepFirst(s, measured, null, next, { madeUp: true });
    expect(next).toHaveBeenCalledTimes(1); expect(s.view).toBeNull();
  });

  it('goes on when there is no film, when it comes too late, and when no picture is drawn any more', async () => {
    for (const film of [Promise.resolve(null), new Promise<null>(() => {})]) {
      const s = court(), next = vi.fn(); sweepFirst(s, measured, film, next); await vi.advanceTimersByTimeAsync(2300);
      expect(next).toHaveBeenCalledTimes(1); expect(s.view).toBeNull();
    }
    const { s, next } = await run(1); await vi.advanceTimersByTimeAsync(9000);
    expect(next).toHaveBeenCalledTimes(1); s.same();
  });
});
