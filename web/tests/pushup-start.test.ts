import { describe, expect, it } from 'vitest';
import type { Rep } from '../src/contract';
import type { Feel } from '../src/feel';
import { LESSONS, newProgress } from '../src/learn';
import { Play } from '../src/play';
import type { PoseFrame } from '../src/types';
import { J } from '../src/types';
import { filmed, set, type One, type Scene } from './front-body';

/** Made-up bodies only: a set of push-ups in front of the laptop, by somebody who does not wait for the game. */
const DEEP = LESSONS.find((l) => l.id === 'pushup-depth')!;
const times = (n: number, one: One = {}) => Array.from({ length: n }, () => one);

/** The first lesson about depth, with as many repetitions as wanted. `hips` moves the hidden hips to that many shoulder widths under the shoulders. */
function game(pictures: { t: number; f: PoseFrame | null }[], n: number) {
  const reps: Rep[] = [], at: number[] = [], shown = new Set<string>(), lesson = { ...DEEP, spec: { ...DEEP.spec, repsPerSet: n } };
  let now = 0;
  const play = new Play({ stage() {}, sound: new Proxy({}, { get: () => () => {} }) as unknown as Feel, height: () => null, save() {}, draw() {}, onRep: (r) => { reps.push(r); at.push(now); } });
  play.open(newProgress(), [lesson]);
  play.session.choose(lesson.id);
  play.session.start();
  for (const { t, f } of pictures) {
    now = t;
    play.picture(t);
    if (f) play.body(f);
    play.tick(t);
    const s = play.session.state;
    if ('message' in s && s.message) shown.add(s.message);
  }
  return { reps, at, shown: [...shown], phase: play.session.state.phase };
}
const film = (reps: One[], lead: number, scene: Scene = {}) => { const { at, ms } = set(reps, lead); return filmed(at, ms, scene); };
const lowHips = (pictures: { t: number; f: PoseFrame | null }[], widths: number, sure = 0.3) => pictures.map(({ t, f }) => {
  if (!f?.picture) return { t, f };
  const p = [...f.picture], y = (a: number) => p[a * 3 + 1], wide = Math.hypot(p[J.leftShoulder * 3] - p[J.rightShoulder * 3], y(J.leftShoulder) - y(J.rightShoulder));
  for (const i of [J.leftHip, J.rightHip]) { p[i * 3 + 1] = (y(J.leftShoulder) + y(J.rightShoulder)) / 2 + widths * wide; p[i * 3 + 2] = sure; }
  return { t, f: { ...f, picture: p } };
});

describe('somebody who starts his push-ups at once', () => {
  for (const [name, one] of [['1.1 s each', { down: 500, up: 400, rest: 200 }], ['1.45 s each', { down: 650, up: 550, rest: 250 }], ['1.7 s each', { down: 750, up: 650, rest: 300 }], ['2.1 s each', { down: 1000, up: 800, rest: 300 }]] as [string, One][]) for (const lead of [0, 300, 700]) it(`${name}, ${lead} ms after he is on his hands: every one counts`, () => {
    for (const seed of [1, 2]) {
      const r = game(film(times(8, one), lead, { seed }), 8);
      expect(r.reps, `seed ${seed}`).toHaveLength(8);
      expect(r.phase).toBe('result');
    }
  });
  it('with three times the noise, on knees, half a metre away', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) expect(game(film(times(5), 2500, { seed, noise: 3, knees: true, far: 0.5, tilt: 26 }), 5).reps, `seed ${seed}`).toHaveLength(5);
  });
});

describe('hips that nobody sees', () => {
  for (const widths of [1, 1.3, 1.5]) it(`guessed ${widths} shoulder widths under the shoulders`, () => expect(game(lowHips(film(times(5), 1500), widths), 5).reps).toHaveLength(5));
});
