import { describe, expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { Session } from '../src/app';
import type { JumpClip } from '../src/contract';
import { JumpWatcher } from '../src/jump';
import type { PoseFrame } from '../src/types';
import { dice, listen, spread } from './flow-noise';
import { NOT_JUMPS, randomPlan, truthOf, type Kind } from './jump.study';
import { webFilm, type WebCamera } from './web-camera';

/**
 * Simulation results: a made-up athlete and made-up noise, sent through the page's real path one frame at a time. They show
 * that the code holds together, not how good it is on a person: that needs a tape measure, see docs/results.md.
 */
const camera = (fps: number): WebCamera => ({ fps, jitter: 0.03, drop: 0.05 });
const HEIGHT = 178.5;

function play(kind: Kind, seed: number, c: WebCamera, set: Partial<{ bodyHeightCm: number | null; begin: number }> = {}) {
  const d = dice(seed), a = new Athlete(kind, 0).to(null, 2200).jump(randomPlan(kind, d)).to(null, 1200), t = a.jumps[0];
  const w = new JumpWatcher({ exercise: kind, bodyHeightCm: set.bodyHeightCm === undefined ? HEIGHT : set.bodyHeightCm }), clips: { at: number; clip: JumpClip }[] = [];
  const frames = webFilm(a, a.end, c, d), begin = frames.find((f) => f.t >= (set.begin ?? 1200))!.t;
  for (const f of frames) { if (f.t === begin) w.begin(f.t); const clip = w.push(f); if (clip) clips.push({ at: f.t, clip }); }
  return { a, t, truth: truthOf(a, t), clips, frames, begin };
}

describe('JumpWatcher, on made-up jumps through the page\'s own tracking', () => {
  it.each([['highjump', 30], ['highjump', 60], ['broadjump', 30], ['broadjump', 60]] as [Kind, number][])('%s at %i frames a second: every jump once, soon after the landing', (kind, fps) => {
    const height: number[] = [], distance: number[] = [], late: number[] = [];
    let inside = 0;
    for (let i = 0; i < 25; i++) {
      const { clips, truth, t } = play(kind, 100 + i, camera(fps));
      expect(clips, `jump ${i}`).toHaveLength(1);
      const { clip, at } = clips[0];
      late.push(at - t.landed);
      height.push(clip.rep.heightCm! - truth.heightCm);
      if (Math.abs(clip.rep.heightCm! - truth.heightCm) <= clip.heightError!) inside++;
      if (kind === 'broadjump') distance.push(clip.rep.distanceCm! - truth.distanceCm); else expect(clip.rep.distanceCm).toBeNull();
    }
    expect(spread(height).typical).toBeLessThan(5);
    expect(inside).toBeGreaterThanOrEqual(23);
    if (distance.length) expect(spread(distance).typical).toBeLessThan(6);
    expect(Math.max(...late)).toBeLessThan(900);
  }, 60_000);

  it('gives Session clips that it accepts, and Session gives stars for them', () => {
    const session = new Session({ save: () => true }), kind = 'broadjump';
    void session.goal('add 10 cm to my broad jump');
    expect(session.state.phase).toBe('lesson');
    session.start();
    const spec = (session.state as unknown as { lesson: { spec: { exercise: Kind; sets: number; repsPerSet: number; restSeconds: number } } }).lesson.spec, total = spec.sets * spec.repsPerSet;
    expect(spec.exercise).toBe(kind);
    const d = dice(4), a = new Athlete(kind, 0).to(null, 2500);
    for (let i = 1; i <= total; i++) a.jump(randomPlan(kind, d)).to(null, 2500 + (i % spec.repsPerSet ? 0 : spec.restSeconds * 1000));
    const w = new JumpWatcher({ exercise: kind, bodyHeightCm: HEIGHT });
    let made = 0, taken = 0, phase = '';
    for (const f of webFilm(a, a.end, camera(30), d)) {
      session.tick(f.t);
      session.frame(f);
      if (session.state.phase === 'playing' && phase !== 'playing') w.begin(f.t);
      phase = session.state.phase;
      const clip = w.push(f);
      if (!clip || phase !== 'playing') continue;
      made++;
      const before = (session.state as { reps: unknown[] }).reps.length;
      session.jump(clip);
      if ((session.state as { reps: unknown[] }).reps.length === before + 1) taken++;
      if ((session.state.phase as string) === 'result') break;
    }
    expect(taken).toBe(made);
    expect(made).toBe(total);
    expect(session.state).toMatchObject({ phase: 'result', earned: { measured: true } });
  });

  it('keeps to the times Session asks for, also when the dip began before the game said go', () => {
    const first = play('broadjump', 12, camera(30)), dip = first.t.start;
    const { clips, begin } = play('broadjump', 12, camera(30), { begin: dip + 150 }), { clip } = clips[0], { rep, frames } = clip;
    expect(rep.start).toBeGreaterThanOrEqual(begin);
    expect(rep.start).toBeLessThanOrEqual(rep.bottom);
    expect(rep.bottom).toBeLessThan(clip.takeoff);
    expect(clip.takeoff).toBeLessThan(clip.top);
    expect(clip.top).toBeLessThan(clip.land);
    expect(clip.land).toBeLessThanOrEqual(rep.end);
    expect(frames[0].t).toBeGreaterThanOrEqual(begin);
    expect(frames[0].t).toBeLessThan(clip.takeoff);
    expect(frames[frames.length - 1].t).toBeGreaterThan(clip.land);
    frames.forEach((f, i) => { if (i) expect(f.t).toBeGreaterThan(frames[i - 1].t); });
  });

  it('gives nothing before begin, and nothing for a jump that was already on its way', () => {
    expect(play('highjump', 5, camera(30), { begin: 3600 }).clips).toHaveLength(0);
  });

  it('leaves the distance empty without a body height, and the angles empty when the player faces the camera', () => {
    expect(play('broadjump', 9, camera(30), { bodyHeightCm: null }).clips[0].clip.rep).toMatchObject({ distanceCm: null, heightCm: expect.any(Number) });
    expect(play('highjump', 9, { ...camera(30), turned: 80 }).clips[0].clip.rep).toMatchObject({ lowAngle: null, extendAngle: null, landAngle: null, armSwing: null, heightCm: expect.any(Number) });
  });

  it('says how far the player is turned away, and measures no broad jump beyond 20 degrees', () => {
    for (const turned of [0, 15, 30, 45]) {
      const d = dice(31), a = new Athlete('broadjump', 0).to(null, 2200), w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      expect(w.turned).toBeNull();
      webFilm(a, a.end, { ...camera(30), turned }, d).forEach((f) => w.push(f));
      expect(Math.abs(w.turned! - turned)).toBeLessThan(6);
    }
    expect(play('broadjump', 11, { ...camera(30), turned: 30 }).clips[0].clip).toMatchObject({ heightError: null, rep: { distanceCm: null, heightCm: null, flightMs: null, takeoffAngle: null } });
    expect(play('highjump', 11, { ...camera(30), turned: 60 }).clips[0].clip.rep.heightCm).toEqual(expect.any(Number));
  });

  it('gives no distance when the tracker had lost the body just before the jump', () => {
    const d = dice(8), a = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1200), t = a.jumps[0].takeoff, w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
    w.begin(0);
    const lost = webFilm(a, a.end, camera(30), d).map((f) => (f.t > t - 1300 && f.t < t - 500 ? { ...f, joints: f.joints.map((v, i) => (i % 3 === 0 ? f.joints[69] + (v - f.joints[69]) * 0.6 : v * 0.6)) } : f));
    const clip = lost.map((f) => w.push(f)).find((c) => c);
    expect(clip?.rep.distanceCm).toBeNull();
  });

  it.each(Object.keys(NOT_JUMPS).filter((k) => k !== 'picking up the phone'))('does not take %s for a jump', (what) => {
    for (let i = 0; i < 6; i++) {
      const d = dice(700 + i), a = NOT_JUMPS[what](new Athlete('broadjump', 0).to(null, 1500), d), w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      w.begin(0);
      expect(webFilm(a, a.end, camera(30), d).filter((f) => w.push(f))).toHaveLength(0);
    }
  }, 60_000);

  it('uses the AirPod for the time in the air only', () => {
    const d = dice(3), a = new Athlete('highjump', 0).to(null, 2200).jump().to(null, 1200), w = new JumpWatcher({ exercise: 'highjump', bodyHeightCm: HEIGHT, place: 'waist' });
    listen(a, 0, a.end, 'waist', d).forEach((s) => w.air(s));
    w.begin(1200);
    const clip = webFilm(a, a.end, camera(30), d).map((f) => w.push(f)).find((c) => c)!;
    expect(clip.rep).toMatchObject({ seenBy: 'both', impact: null, shake: null });
  });

  it('never throws, whatever the tracker sends', () => {
    const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
    w.begin(0);
    const odd: PoseFrame[] = Array.from({ length: 200 }, (_, i) => ({ t: i * 33, footHeight: NaN, joints: i % 3 ? new Array(99).fill(NaN) : [] }));
    expect(odd.map((f) => w.push(f)).every((c) => c === null)).toBe(true);
  });
});
