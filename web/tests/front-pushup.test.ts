import { describe, expect, it } from 'vitest';
import { FrontPushup, type FrontRep } from '../src/moves/front-pushup';
import { J } from '../src/types';
import { filmed, type Now, type One, type Scene, set } from './front-body';

/** Made-up players only. No real person was filmed from the front for these. */
function count(at: (t: number) => Now, ms: number, scene: Scene = {}) {
  const c = new FrontPushup(), reps: FrontRep[] = [], times: number[] = [];
  for (const { t, f } of filmed(at, ms, scene)) {
    const r = f && c.push(f);
    if (r) { reps.push(r); times.push(t); }
  }
  return { reps, times, c };
}
const play = (reps: One[], scene: Scene = {}) => { const { at, ms } = set(reps); return count(at, ms, scene); };
const times = (n: number, r: One = {}) => Array.from({ length: n }, () => r);

describe('counts push-ups right in front of the laptop', () => {
  for (const fps of [25, 60]) for (const knees of [false, true]) for (const far of [0.5, 0.8, 1.5])
    it(`${far} m away, on ${knees ? 'knees' : 'toes'}, ${fps} pictures a second`, () => {
      for (const seed of [1, 2, 3]) {
        const { reps } = play(times(6), { fps, knees, far, seed, tilt: far < 0.6 ? 26 : 14 });
        expect(reps).toHaveLength(6);
        for (const r of reps) { expect(r.flaw).toBeNull(); expect(r.lineOff).toBeNull(); expect(r.front.sag).toBeNull(); }
      }
    });
  // A tracker can be calmer than these made-up pictures. Trembling must not be what makes a slow one count.
  for (const noise of [0.05, 1]) for (const [name, n, one] of [['three seconds down', 3, { down: 3000, up: 2000 }], ['five seconds down', 2, { down: 5000, up: 2500 }], ['a third of the way, slowly', 3, { depth: 0.35, down: 2500, up: 2000 }], ['a third of the way', 5, { depth: 0.35 }]] as [string, number, One][])
    it(`${name}, in a ${noise < 1 ? 'calm' : 'trembling'} picture`, () => { for (const [far, tilt, fps, seed] of [[0.6, 24, 60, 1], [0.8, 14, 30, 2], [1.2, 12, 30, 3]]) expect(play(times(n, one), { far, tilt, fps, seed, noise }).reps, `${far} m`).toHaveLength(n); });
  it('with the screen leaned back so far that the hands are never in the picture', () => { for (const tilt of [20, 28]) expect(play(times(5), { tilt, far: 0.7 }).reps, `${tilt}`).toHaveLength(5); });
  it('with a wrist that gets lost, and both', () => {
    for (const joints of [[J.leftWrist], [J.leftWrist, J.rightWrist], [J.rightElbow], [J.nose, J.leftEar, J.rightEar]]) expect(play(times(5), { lost: [{ joints, from: 3000, to: 8000 }] }).reps, joints.join()).toHaveLength(5);
  });
  it('with a face that leaves the picture at the bottom, and nobody found there', () => {
    const { at, ms } = set(times(5, { hold: 300 })), droops = (t: number) => ({ ...at(t), nod: 3.5 * at(t).left });
    let away = 0;
    for (const { f } of filmed(droops, ms, { tilt: 26, gone: true })) if (!f) away++;
    expect(away).toBeGreaterThan(20);
    expect(count(droops, ms, { tilt: 26, gone: true }).reps).toHaveLength(5);
  });
});

describe('counts sloppy ones too, and says what was wrong', () => {
  it('shallow', () => {
    for (const depth of [0.45, 0.55]) {
      const { reps } = play(times(6, { depth }));
      expect(reps, `${depth}`).toHaveLength(6);
      for (const r of reps) expect(r.flaw).toMatch(/way down/);
    }
  });
  it('one arm does the work', () => {
    const { reps } = play(times(5, { left: 1.1, right: 0.55 }));
    expect(reps).toHaveLength(5);
    expect(reps.filter((r) => r.flaw === 'Left arm did the work').length).toBeGreaterThanOrEqual(4);
  });
  it('fast', () => { for (const fps of [25, 60]) expect(play(times(8, { down: 350, up: 300, rest: 60 }), { fps }).reps).toHaveLength(8); });
  it('with a pause half way down, as one', () => expect(play(times(4, { half: 700, down: 1200 })).reps).toHaveLength(4));
  it('never straight at the top, and the next one is not lost', () => {
    const { reps } = play([{}, { top: 0.4 }, { top: 0.4 }, { top: 0.4 }, {}, {}]);
    expect(reps).toHaveLength(6);
    expect(reps.filter((r) => r.flaw === 'Arms not straight at the top').length).toBeGreaterThanOrEqual(2);
  });
  it('good and bad ones mixed', () => {
    const { reps } = play([{}, { depth: 0.5 }, {}, { depth: 0.45, down: 400, up: 300 }, {}, { depth: 0.5 }, {}]);
    expect(reps).toHaveLength(7);
    expect(reps.map((r) => r.flaw === null)).toEqual([true, false, true, false, true, false, true]);
  });
  it('sagging hips stay unknown from here', () => { const { reps } = play(times(4, { sag: 0.12 })); expect(reps).toHaveLength(4); for (const r of reps) expect(r.front.sag).toBeNull(); });
  it('counts before the player is back at the top, or right after', () => {
    const { times: at } = play([{ down: 1000, up: 800, rest: 1500 }]);
    expect(at[0]).toBeLessThan(1500 + 1800 + 150);
  });
});

/** The hidden hips so many shoulder widths under the shoulders: what the tracker may guess, as if the player stood. */
const lowHips = (at: (t: number) => Now, ms: number, widths: number, score: number, scene: Scene) => {
  const c = new FrontPushup(), reps: FrontRep[] = [];
  let ready = false;
  for (const { f } of filmed(at, ms, scene)) {
    if (!f?.picture) continue;
    const p = [...f.picture], y = (a: number) => p[a * 3 + 1], wide = Math.hypot(p[J.leftShoulder * 3] - p[J.rightShoulder * 3], y(J.leftShoulder) - y(J.rightShoulder));
    for (const i of [J.leftHip, J.rightHip]) { p[i * 3 + 1] = (y(J.leftShoulder) + y(J.rightShoulder)) / 2 + widths * wide; p[i * 3 + 2] = score; }
    const r = c.push({ ...f, picture: p });
    if (r) reps.push(r);
    ready ||= c.ready;
  }
  return { reps, ready };
};
const PLACES = [[0.5, 26, 1], [0.6, 24, 2], [0.8, 14, 3], [1.2, 12, 4]] as const;

describe('hips that the tracker guesses under the chest', { timeout: 30000 }, () => {
  for (const widths of [1.1, 1.3, 1.6]) for (const score of [0.3, 0.8]) it(`${widths} shoulder widths, score ${score}`, () => {
    for (const [far, tilt, seed] of PLACES) for (const one of [{}, { depth: 0.4 }]) { const { at, ms } = set(times(5, one)); expect(lowHips(at, ms, widths, score, { far, tilt, seed }).reps, `${far} m`).toHaveLength(5); }
  });
  it('one alone is not enough, since getting down looks the same', () => {
    for (const [far, tilt, seed] of PLACES) { const { at, ms } = set([{}]); expect(lowHips(at, ms, 1.4, 0.3, { far, tilt, seed })).toEqual({ reps: [], ready: false }); }
  });
});

describe('numbers', () => {
  it('knows deep from shallow, and how long down and up took', () => {
    const { reps } = play([{ down: 1200, up: 700 }, { down: 1200, up: 700 }, { depth: 0.6, down: 1200, up: 700 }]);
    expect(reps[0].front.depth!).toBeGreaterThan(0.85);
    expect(reps[2].front.depth!).toBeLessThan(0.7);
    expect(reps[0].downMs! / 1200).toBeCloseTo(1, 0.4); expect(reps[0].upMs! / 700).toBeCloseTo(1, 0.4);
  });
  it('sees elbows that point straight out', () => {
    const wide = play(times(3), { flare: 85 }).reps, close = play(times(3), { flare: 20 }).reps;
    for (const r of wide) expect(r.front.flare!).toBeGreaterThan(60);
    for (const r of close) expect(r.front.flare!).toBeLessThan(45);
  });
});

describe('counts nothing for', () => {
  const still = (more: (t: number) => Partial<Now>) => (t: number): Now => ({ left: 0, right: 0, ...more(t) });
  const wave = (t: number, ms: number) => (1 - Math.cos((2 * Math.PI * Math.max(0, t - 1500)) / ms)) / 2;
  const none = (name: string, at: (t: number) => Now, scene: Scene = {}) => it(name, () => { for (const seed of [1, 2, 3]) expect(count(at, 12_000, { ...scene, seed }).reps).toHaveLength(0); });
  none('holding still at the top', still(() => ({})), { noise: 1.5 });
  none('nodding', still((t) => ({ nod: wave(t, 1200) })));
  none('nodding with the hands out of the picture', still((t) => ({ nod: wave(t, 1200) })), { tilt: 24 });
  none('scratching the head', still((t) => ({ scratch: Math.floor(t / 2000) % 2 })));
  none('standing up', still((t) => ({ lift: Math.min(1, Math.max(0, (t - 2500) / 1200)) })));
  for (const [far, tilt] of [[0.45, 6], [0.45, 24], [0.75, 6], [0.75, 24], [1, 24]]) none(`leaning in far, ${far} m from a screen at ${tilt} degrees`, still((t) => ({ lean: 50 * wave(t, 4000) })), { sitting: true, far, tilt, high: 0.2 });
  none('typing at a desk', still(() => ({})), { sitting: true, far: 0.55, high: 0.2 });
  none('leaning in to the screen and back', still((t) => ({ lean: 35 * wave(t, 2500) })), { sitting: true, far: 0.55, high: 0.2 });
  none('scratching the head at a desk', still((t) => ({ scratch: wave(t, 1500) })), { sitting: true, far: 0.55, high: 0.2 });
});
