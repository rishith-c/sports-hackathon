import { describe, expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { Session } from '../src/app';
import type { JumpClip } from '../src/contract';
import { JumpWatcher, legSeen } from '../src/jump';
import { J, type PoseFrame } from '../src/types';
import { dice, listen, spread } from './flow-noise';
import { NOT_JUMPS, randomPlan, truthOf, type Kind } from './jump.study';
import { webFilm, type WebCamera } from './web-camera';

/**
 * Simulation results: a made-up athlete and made-up noise, sent through the page's real path one frame at a time. They show
 * that the code holds together, not how good it is on a person: that needs a tape measure, see docs/results.md.
 */
const camera = (fps: number): WebCamera => ({ fps, jitter: 0.03, drop: 0.05, strict: true });
// This camera pivots around the middle of the jump, 1.2 m ahead of the starting
// feet. Move it back for front views so both ankles stay in the picture.
const front = (turned: number): WebCamera => ({ ...camera(30), turned, far: 4.5 });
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
    // Back to the start after each jump, else the player leaves the picture.
    for (let i = 1; i <= total; i++) { const x = () => a.body(a.end - 1).frame.joints[J.leftAnkle * 3], from = x(); a.jump(randomPlan(kind, d)).to(null, 900); a.walk(from - x()).to(null, 2500 + (i % spec.repsPerSet ? 0 : spec.restSeconds * 1000)); }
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
    expect(play('highjump', 9, front(80)).clips[0].clip.rep).toMatchObject({ lowAngle: null, extendAngle: null, landAngle: null, armSwing: null, heightCm: expect.any(Number) });
  });

  it('rejects a front view with both ankles cut off before and after the jump', () => {
    // The watcher allows a small ankle overhang. Move closer to crop both feet throughout the stance.
    const { frames, clips, t } = play('highjump', 9, { ...camera(30), turned: 80, far: 2.9 });
    const standing = frames.filter(f => f.t < t.start || f.t > t.landed + 600);
    expect(standing.length).toBeGreaterThan(20);
    expect(standing.some(f => !legSeen(f))).toBe(true);
    expect(clips).toHaveLength(0);
  });

  it('says how far the player is turned away, also at the edge of the picture', () => {
    for (const turned of [0, 15, 30, 45]) {
      const d = dice(31), a = new Athlete('broadjump', 0).to(null, 2200), w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      expect(w.turned).toBeNull();
      webFilm(a, a.end, { ...camera(30), turned }, d).forEach((f) => w.push(f));
      expect(Math.abs(w.turned! - turned), `turned ${turned}`).toBeLessThan(8);
    }
  });

  it.each([0, 10, -10, 20, -20, 30, -30])('measures a broad jump with the camera turned %i degrees, with an error that holds', (turned) => {
    let inside = 0, measured = 0;
    const promised: number[] = [];
    for (let i = 0; i < 20; i++) {
      const { clips, truth } = play('broadjump', 300 + i, { ...camera(30), turned }), clip = clips[0]?.clip;
      if (clip?.rep.distanceCm == null) continue;
      measured++; promised.push(clip.distanceErrorCm!);
      if (Math.abs(clip.rep.distanceCm - truth.distanceCm) <= clip.distanceErrorCm!) inside++;
    }
    // At 20 degrees, where the page asks for a turn, the floor moves in the picture and up to 4 of 20 jumps are missed. They get no number, never a wrong one.
    if (Math.abs(turned) <= 20) expect(measured).toBeGreaterThanOrEqual(Math.abs(turned) < 20 ? 18 : 16);
    expect(inside).toBeGreaterThanOrEqual(Math.floor(measured * 0.95));
    // Someone who stands side on gets a sharp number, someone turned gets a wide one.
    if (!turned) expect(spread(promised).typical).toBeLessThan(12); else if (Math.abs(turned) >= 20) expect(Math.min(...promised)).toBeGreaterThan(12);
  }, 60_000);

  it('does not mistake a new floor after a diagonal jump for time in the air', () => {
    for (const seed of [301, 303, 309, 317]) {
      const { clips, t, truth, frames } = play('broadjump', seed, { ...camera(30), turned: 20 });
      const reset = frames.find((f, i) => f.t > t.landed && f.footHeight === 0 && frames[i - 1]?.footHeight > 0.10);
      expect(reset).toBeDefined();
      expect(clips).toHaveLength(1);
      const { clip } = clips[0];
      expect(Math.abs(clip.land - t.landed)).toBeLessThan(1000 / 30);
      expect(clip.rep.distanceCm).not.toBeNull();
      expect(Math.abs(clip.rep.distanceCm! - truth.distanceCm)).toBeLessThanOrEqual(clip.distanceErrorCm!);
    }
  });

  // Rishith jumped, was not side on and heard "I couldn't measure that one" (15:27). Every jump gets a number now, a rough one when it is.
  it.each([60, -60, 75, -75])('finds a broad jump turned %i degrees and gives a distance whose wide error holds, no height', (turned) => {
    let found = 0, inside = 0;
    for (let i = 0; i < 12; i++) {
      const { clips, truth } = play('broadjump', 700 + i, { ...camera(30), turned, ...(turned > 60 && { far: 4.3 }) });
      expect(clips.length, `jump ${i}`).toBeLessThanOrEqual(1);
      if (!clips.length) continue;
      const { clip } = clips[0];
      found++;
      expect(clip).toMatchObject({ heightError: null, rep: { heightCm: null, flightMs: null, takeoffAngle: null } });
      if (clip.rep.distanceCm == null) { expect(clip.rep.distanceCm).toBeNull(); continue; }
      expect(clip.distanceErrorCm!).toBeGreaterThanOrEqual(0.2 * clip.rep.distanceCm);
      if (Math.abs(clip.rep.distanceCm - truth.distanceCm) <= clip.distanceErrorCm!) inside++;
    }
    expect(found).toBeGreaterThanOrEqual(10);
    expect(inside).toBeGreaterThanOrEqual(found - 1);
  }, 60_000);

  it('still gives a height to a high jump that is filmed from the front', () => {
    expect(play('highjump', 11, { ...camera(30), turned: 60, far: 4.3 }).clips[0].clip.rep.heightCm).toEqual(expect.any(Number));
  });

  it('promises a wider height error when a high jump is filmed from the front', () => {
    let inside = 0;
    for (let i = 0; i < 20; i++) { const { clips, truth } = play('highjump', 500 + i, front(85)), { clip } = clips[0]; if (Math.abs(clip.rep.heightCm! - truth.heightCm) <= clip.heightError!) inside++; }
    expect(inside).toBeGreaterThanOrEqual(19);
  }, 60_000);

  it('leaves out frames in which the model only guessed a body, and without the picture gives no distance after a loss', () => {
    const d = dice(8), a = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1200), t = a.jumps[0], film = webFilm(a, a.end, camera(30), d);
    const lost = film.map((f) => (f.t > t.takeoff - 1300 && f.t < t.takeoff - 500 ? { ...f, joints: f.joints.map((v, i) => (i % 3 === 0 ? f.joints[69] + (v - f.joints[69]) * 0.6 : v * 0.6)), picture: f.picture!.map((v, i) => (i % 3 === 2 ? 0.2 : v * 0.6)) } : f));
    const run = (frames: PoseFrame[]) => { const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT }); w.begin(0); return frames.map((f) => w.push(f)).find((c) => c); };
    const clip = run(lost)!;
    expect(Math.abs(clip.rep.distanceCm! - truthOf(a, t).distanceCm)).toBeLessThanOrEqual(clip.distanceErrorCm!);
    expect(run(lost.map(({ picture: _, ...f }) => f))?.rep.distanceCm ?? null).toBeNull();
  });

  it.each(Object.keys(NOT_JUMPS).filter((k) => k !== 'picking up the phone'))('does not take %s for a jump', (what) => {
    for (let i = 0; i < 6; i++) {
      const d = dice(700 + i), a = NOT_JUMPS[what](new Athlete('broadjump', 0).to(null, 1500), d), w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      w.begin(0);
      expect(webFilm(a, a.end, camera(30), d).filter((f) => w.push(f))).toHaveLength(0);
    }
  }, 60_000);

  // Rishith sat in front of the laptop at 14:27, one knee and the chest in the picture, and read "95 cm".
  it('never makes a jump of someone who is too near: sitting, leaning in, walking up to the laptop, or jumping without legs', () => {
    const near: Record<string, (t: number, end: number) => number> = { 'at the desk': () => 1.1, 'leaning in': (t) => 1.3 + 0.3 * Math.sin(t / 260), 'walking up': (t, end) => 3.2 - 2.4 * Math.min(1, t / (end - 900)), 'a step too near': () => 2 };
    const does: Record<string, (a: Athlete, d: ReturnType<typeof dice>) => Athlete> = { ...NOT_JUMPS, 'a real jump': (a, d) => a.to(null, 700).jump(randomPlan('broadjump', d)).to(null, 1500) };
    for (const [where, far] of Object.entries(near)) for (const [what, move] of Object.entries(does)) for (let i = 0; i < 4; i++) {
      if (where === 'walking up' && what === 'a real jump') continue;
      const d = dice(1700 + i), a = move(new Athlete('broadjump', 0).to(null, 1500), d);
      for (const guessed of [false, true]) {
        const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
        w.begin(0);
        const film = webFilm(a, a.end, { ...camera(30), far: (t) => far(t, a.end) }, dice(1700 + i));
        // The model also invents the legs it cannot see, and puts them into the picture.
        const seen = guessed ? film.map((f) => ({ ...f, picture: f.picture!.map((v, k) => { const joint = Math.floor(k / 3); return joint < 25 || f.picture![joint * 3 + 1] < 1 ? v : k % 3 === 1 ? 0.9 + (v - 1) * 0.05 : k % 3 === 2 ? 0.3 : v; }) })) : film;
        expect(seen.filter((f) => w.push(f)), `${what}, ${where}, ${guessed}`).toHaveLength(0);
      }
    }
  }, 60_000);

  it('measures a jump right after the player walked there from the camera', () => {
    for (let i = 0; i < 6; i++) {
      const d = dice(1200 + i), a = new Athlete('broadjump', 0).to(null, 3600).jump(randomPlan('broadjump', d)).to(null, 1200), t = a.jumps[0], cm = truthOf(a, t).distanceCm;
      // From 2 m away to 3.8 m, upright all the time, and there 1.3 seconds before the take-off.
      const far = (at: number) => 2 + 1.8 * Math.min(1, Math.max(0, (at - (t.takeoff - 3400)) / 2100)), w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      w.begin(200);
      const clips = webFilm(a, a.end, { ...camera(30), far }, d).flatMap((f) => w.push(f) ?? []);
      expect(clips).toHaveLength(1);
      expect(Math.abs(clips[0].rep.distanceCm! - cm)).toBeLessThanOrEqual(clips[0].distanceErrorCm!);
    }
  }, 60_000);

  it('counts a jump with a step after the landing too, and marks it', () => {
    for (const [by, wait] of [[0, 0], [-0.35, 100], [-0.6, 250], [0.4, 100]]) for (let i = 0; i < 8; i++) {
      const d = dice(900 + i), a = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1200), t = a.jumps[0], cm = truthOf(a, t).distanceCm, real = a.body.bind(a);
      // One foot goes first, then the other, and the rest of the body with them.
      a.body = (at) => {
        const b = real(at), joints = [...b.frame.joints], u = (at - t.landed - wait) / 280, ease = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); }, one = by * ease(u), two = by * ease(u - 1.1);
        for (let j = 0; j < 33; j++) joints[j * 3] += j < 25 ? (one + two) / 2 : j % 2 ? one : two;
        return { ...b, frame: { ...b.frame, joints } };
      };
      const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: HEIGHT });
      w.begin(1200);
      const clips = webFilm(a, a.end, camera(30), d).flatMap((f) => w.push(f) ?? []);
      expect(clips).toHaveLength(1);
      expect(clips[0].stepped).toBe(by !== 0);
      expect(Math.abs(clips[0].rep.distanceCm! - cm)).toBeLessThanOrEqual(clips[0].distanceErrorCm!);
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
