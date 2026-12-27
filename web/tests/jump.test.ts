import { describe, expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { airFlight, believable, checkFlight, findContact, JumpFinder, measureJump } from '../src/jump';
import { dice, film, listen, spread } from './flow-noise';
import { falseJumps, measureAir, measureAll, NOT_JUMPS, oneJump, truthOf } from './jump.study';

/**
 * Simulation results: the jumps are made up, with true values that are known. Real jumps need a tape measure, see docs/results.md.
 * These are small, quick samples. The numbers from 200 jumps at each frame rate are in the report.
 */
const CLEAN = { fps: 120, jitter: 0, drop: 0 }, NOISY = { fps: 60, jitter: 0.03, drop: 0.05, flip: 0.02 };

describe('one clean jump', () => {
  it.each(['highjump', 'broadjump'] as const)('%s: measures what the made-up athlete did', (kind) => {
    const j = oneJump(kind, CLEAN, 7), c = measureJump({ exercise: kind, n: 1, frames: j.frames, seen: j.seen, contact: { takeoff: j.t.takeoff, land: j.t.landed, offMs: 4 }, bodyHeightCm: 178.5, scaled: true, facing: 1 })!, truth = truthOf(j.a, j.t);
    expect(Math.abs(c.rep.heightCm! - truth.heightCm)).toBeLessThan(0.2);
    for (const k of ['lowAngle', 'extendAngle', 'landAngle', 'armSwing'] as const) expect(Math.abs(c.rep[k]! - truth[k]), k).toBeLessThan(7);
    if (kind === 'broadjump') {
      expect(Math.abs(c.rep.distanceCm! - truth.distanceCm)).toBeLessThan(2);
      expect(Math.abs(c.rep.takeoffAngle! - truth.takeoffAngle)).toBeLessThan(2);
    } else expect(c.rep).toMatchObject({ distanceCm: null, takeoffAngle: null });
    expect(c.takeoff).toBeLessThan(c.top);
    expect(c.top).toBeLessThan(c.land);
  });

  it('never makes up what nobody measured', () => {
    const j = oneJump('broadjump', CLEAN, 7), all = { exercise: 'broadjump' as const, n: 1, frames: j.frames, seen: j.seen, scaled: true };
    expect(measureJump({ ...all, bodyHeightCm: null })!.rep.distanceCm).toBeNull();
    expect(measureJump({ ...all, bodyHeightCm: 178.5, facing: 0 })!.rep).toMatchObject({ lowAngle: null, extendAngle: null, landAngle: null, armSwing: null });
    const cut = j.frames.map((f, i) => [f, j.seen[i]] as const).filter(([f]) => f.t < j.t.landed + 90);
    expect(measureJump({ ...all, frames: cut.map((x) => x[0]), seen: cut.map((x) => x[1]), contact: { takeoff: j.t.takeoff, land: j.t.landed, offMs: 4 }, bodyHeightCm: 178.5 })!.rep.landAngle).toBeNull();
    expect(measureJump({ ...all, frames: j.frames.slice(0, 40), seen: j.seen.slice(0, 40), bodyHeightCm: 178.5 })).toBeNull();
  });

  it('throws out frames that put the body upside down', () => {
    const j = oneJump('broadjump', { ...CLEAN, flip: 0.04 }, 8), ok = believable(j.frames, 'right');
    j.frames.forEach((f, i) => expect(ok[i], `frame ${i}`).toBe(f.joints[28 * 3 + 1] < f.joints[24 * 3 + 1]));
  });
});

describe('many made-up jumps with tracker noise', () => {
  it.each(['highjump', 'broadjump'] as const)('%s: finds every one, and the height is as good as promised', (kind) => {
    const m = measureAll(kind, NOISY, 12, 300);
    expect(m).toMatchObject({ missed: 0, unmeasured: 0 });
    expect(m.inside).toBeGreaterThanOrEqual(11);
    expect(spread(m.errors.heightCm).typical).toBeLessThan(2);
    if (kind === 'broadjump') expect(spread(m.errors.distanceCm).p95).toBeLessThan(5);
  }, 60_000);

  it.each(Object.keys(NOT_JUMPS))('does not take %s for a jump', (what) => {
    expect(falseJumps(what, 'broadjump', { ...NOISY, fps: 30 }, 4)).toMatchObject({ camera: 0, air: 0 });
  }, 60_000);

  it('reports the same jump once', () => {
    const a = new Athlete('highjump', 0).to(null, 1500).jump().to(null, 2500).jump().to(null, 1500), { frames, seen } = film(a, 0, a.end, NOISY, dice(5)), f = new JumpFinder();
    expect(frames.filter((x, i) => f.push(x, seen[i]))).toHaveLength(2);
  });
});

describe('the AirPod', () => {
  it('times a flight in the ears and at the waist, whichever way it points', () => {
    for (const kind of ['highjump', 'broadjump'] as const) for (const place of ['ears', 'waist'] as const) {
      const m = measureAir(kind, place, 30);
      expect(m.none).toBe(0);
      expect(spread(m.errors).typical).toBeLessThan(12);
    }
  });

  it('is not trusted on a swinging arm or leg', () => {
    const j = oneJump('highjump', CLEAN, 3, 'wrist'), c = measureJump({ exercise: 'highjump', n: 1, frames: j.frames, seen: j.seen, bodyHeightCm: 178.5, scaled: true })!;
    for (const place of ['wrist', 'ankle', 'pocket'] as const) expect(checkFlight(c, j.air, place)).toBeNull();
  });

  it('says when it disagrees with the camera', () => {
    const j = oneJump('highjump', CLEAN, 3), c = measureJump({ exercise: 'highjump', n: 1, frames: j.frames, seen: j.seen, bodyHeightCm: 178.5, scaled: true })!;
    expect(checkFlight(c, j.air, 'waist')).toMatchObject({ agree: true });
    expect(checkFlight({ ...c, rep: { ...c.rep, flightMs: c.rep.flightMs! + 90 } }, j.air, 'waist')).toMatchObject({ agree: false });
  });

  it('reports the landing hit only with both AirPods in the ears, because Apple reads one and does not let us choose', () => {
    const j = oneJump('highjump', CLEAN, 3), all = { exercise: 'highjump' as const, n: 1, frames: j.frames, seen: j.seen, bodyHeightCm: 178.5, scaled: true };
    expect(measureJump({ ...all, air: j.air, place: 'waist' })!.rep).toMatchObject({ impact: null, seenBy: 'both' });
    expect(measureJump({ ...all, air: listen(j.a, 0, j.a.end, 'ears', dice(1)), place: 'ears' })!.rep.impact).toBeGreaterThan(1.4);
    expect(measureJump(all)!.rep).toMatchObject({ impact: null, seenBy: 'camera' });
  });

  it('feels no flight in a drop to the floor that is too short, or with no readings', () => {
    expect(airFlight([])).toBeNull();
    const a = new Athlete('highjump', 0).to(null, 1000).jump({ flightMs: 150 }).to(null, 800);
    expect(airFlight(listen(a, 0, a.end, 'waist', dice(2)))).toBeNull();
  });
});

describe('finding take-off and landing without a fast film', () => {
  it('is finer than the time between two frames', () => {
    const errors: number[] = [];
    for (let i = 0; i < 12; i++) { const j = oneJump('highjump', { fps: 30, jitter: 0.01, drop: 0 }, 400 + i), c = findContact(j.frames, j.seen)!; errors.push(c.takeoff - j.t.takeoff, c.land - j.t.landed); }
    expect(spread(errors).typical).toBeLessThan(33 / 3);
  });
});
