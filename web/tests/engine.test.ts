import { describe, expect, it } from 'vitest';
import type { Rep } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME } from '../src/fixtures';
import { Game } from '../src/game/engine';
import { makePlayable } from '../src/game/limits';

const [good, shallow, sagging, fast, earsOnly] = FAKE_REPS;
const at = (n: number): Rep => ({ ...good, n, start: n * 2500, bottom: n * 2500 + 1100, end: n * 2500 + 1900 });

describe('Game', () => {
  it('scores the made-up reps by hand-worked numbers', () => {
    const g = new Game(PUSHUP_GAME);
    expect(g.state.phase).toBe('ready');
    expect(g.onRep(good)).toMatchObject({ phase: 'playing', set: 1, rep: 1, score: 100, streak: 1, form: 1, cue: null });
    expect(g.onRep(shallow)).toMatchObject({ rep: 2, score: 150, streak: 0, form: 0.5, cue: 'Go lower' });
    expect(g.onRep(sagging)).toMatchObject({ rep: 3, score: 220, form: 0.7, cue: 'Keep your hips level' });
    expect(g.onRep(fast)).toMatchObject({ rep: 4, score: 300, form: 0.8, cue: 'Slower on the way down' });
    // Only the AirPods saw this one, so only the 20 points for speed can be earned.
    expect(g.onRep(earsOnly)).toMatchObject({ phase: 'rest', rep: 5, score: 320, form: 1, cue: null });
    expect(g.tally.map((t) => [t.met, t.broken, t.unseen])).toEqual([[3, 1, 1], [3, 1, 1], [4, 1, 0]]);
  });

  it('skips a rule nobody measured: no points, and the streak stays', () => {
    const g = new Game(PUSHUP_GAME);
    g.onRep(at(1)); g.onRep(at(2));
    expect(g.onRep({ ...earsOnly, n: 3 })).toMatchObject({ streak: 2, score: 220 });
  });

  it('keeps the last form when a rep could not be judged at all', () => {
    const g = new Game(PUSHUP_GAME);
    g.onRep(shallow);
    expect(g.onRep({ ...earsOnly, downMs: null })).toMatchObject({ rep: 2, form: 0.5, cue: null, score: 50 });
  });

  it('gives the cue worth the most when several rules break', () => {
    const g = new Game(PUSHUP_GAME);
    expect(g.onRep({ ...good, lowAngle: 130, lineOff: 30, downMs: 300 })).toMatchObject({ form: 0, cue: 'Go lower' });
  });

  it('counts a value exactly on the line as met', () => {
    expect(new Game(PUSHUP_GAME).onRep({ ...good, lowAngle: 95, lineOff: 15, downMs: 900 }).score).toBe(100);
  });

  it('rests between sets, ignores reps while resting, then finishes', () => {
    const g = new Game(PUSHUP_GAME);
    for (let n = 1; n <= 5; n++) g.onRep(at(n));
    const end = at(5).end;
    expect(g.state.phase).toBe('rest');
    expect(g.restLeft(end)).toBe(30);
    expect(g.onRep({ ...at(6), end: end + 5000 })).toMatchObject({ phase: 'rest', rep: 5, score: 500 });
    expect(g.tick(end + 29_999).phase).toBe('rest');
    expect(g.tick(end + 30_000)).toMatchObject({ phase: 'playing', set: 2, rep: 0 });
    for (let n = 20; n < 25; n++) g.onRep(at(n));
    expect(g.state).toMatchObject({ phase: 'done', set: 2, rep: 5, score: g.maxScore, streak: 10 });
    expect(g.onRep(at(30))).toMatchObject({ score: 1000 });
  });
});

describe('makePlayable', () => {
  it('leaves the hand-written game alone', () => expect(makePlayable(PUSHUP_GAME)).toEqual(PUSHUP_GAME));

  it('pulls an unsafe game back inside the limits', () => {
    const g = makePlayable({ ...PUSHUP_GAME, sets: 50, repsPerSet: 1000, restSeconds: 0 });
    expect(g).toMatchObject({ sets: 4, repsPerSet: 12, restSeconds: 15 });
  });

  it('drops rules that make no sense and shares 100 points between the rest', () => {
    const g = makePlayable({ ...PUSHUP_GAME, exercise: 'squat', rules: [
      { metric: 'lineOff', is: 'atMost', value: 10, cue: 'Hips level', points: 50 },
      { metric: 'lowAngle', is: 'atLeast', value: 150, cue: 'Stay high', points: 50 },
      { metric: 'lowAngle', is: 'atMost', value: 10, cue: 'Sit deeper', points: 2 },
      { metric: 'downMs', is: 'atLeast', value: 1000, cue: 'Slow', points: 1 },
    ] });
    expect(g?.rules.map((r) => [r.metric, r.value, r.points])).toEqual([['lowAngle', 75, 67], ['downMs', 1000, 33]]);
  });

  it('turns down an answer with nothing to measure', () => {
    expect(makePlayable({ ...PUSHUP_GAME, rules: [] })).toBeNull();
    expect(makePlayable({ title: 'hi' })).toBeNull();
    expect(makePlayable({ ...PUSHUP_GAME, sets: Number.NaN })).toBeNull();
  });
});
