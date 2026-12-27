import { describe, expect, it } from 'vitest';
import type { GameState, Rep } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { assess, bestStreak, feedback, formatMetric, measurements, progress } from '../src/screens/stats';

const good = FAKE_REPS[0];
const unseen: Rep = { ...FAKE_REPS[4], downMs: null };
const playing: GameState = {
  phase: 'playing', set: 1, rep: 1, score: 100, streak: 1, form: 1, last: good, cue: null,
};

describe('rep feedback and streaks', () => {
  it('uses the rules of the chosen game, including equality at both thresholds', () => {
    expect(FAKE_REPS.map(r => assess(PUSHUP_GAME.rules, r).points)).toEqual([100, 50, 70, 80, 20]);
    expect(assess(SQUAT_GAME.rules, { ...good, lowAngle: 100, downMs: 1000 }).points).toBe(100);
    expect(bestStreak(PUSHUP_GAME, FAKE_REPS)).toBe(1);
    expect(bestStreak(SQUAT_GAME, [good, FAKE_REPS[2]])).toBe(2);
  });

  it('skips unseen reps without awarding a success or breaking a streak', () => {
    expect(bestStreak(PUSHUP_GAME, [good, unseen, good, unseen])).toBe(2);
    expect(bestStreak(PUSHUP_GAME, [unseen])).toBe(0);
    expect(bestStreak(PUSHUP_GAME, [])).toBe(0);
    expect(bestStreak(PUSHUP_GAME, [good, good, FAKE_REPS[1], good])).toBe(2);
    expect(assess(PUSHUP_GAME.rules, { ...unseen, downMs: 0 }).outcome).toBe('retry');
  });

  it('uses one cue, respecting the engine and clearing stale feedback for the next set', () => {
    expect(feedback(PUSHUP_GAME, playing).tone).toBe('good');
    expect(feedback(PUSHUP_GAME, { ...playing, last: FAKE_REPS[1] }).text).toBe('Go lower');
    expect(feedback(PUSHUP_GAME, { ...playing, last: FAKE_REPS[1], cue: 'Try this' }).text).toBe('Try this');
    expect(feedback(PUSHUP_GAME, { ...playing, last: unseen }).tone).toBe('unseen');
    expect(feedback(PUSHUP_GAME, { ...playing, set: 2, rep: 0 }).tone).toBe('ready');
    expect(feedback(PUSHUP_GAME, { ...playing, phase: 'rest' }).detail).toContain('30 seconds');
    expect(feedback(PUSHUP_GAME, { ...playing, phase: 'ready' }).detail).toBe(PUSHUP_GAME.why);
  });
});

describe('game progress', () => {
  it('keeps set progress during rest and when the rep counter resets', () => {
    expect(progress(PUSHUP_GAME, { phase: 'ready', set: 1, rep: 0 }).fraction).toBe(0);
    expect(progress(PUSHUP_GAME, { phase: 'rest', set: 1, rep: 5 }).fraction).toBe(0.5);
    expect(progress(PUSHUP_GAME, { phase: 'playing', set: 2, rep: 0 }).fraction).toBe(0.5);
    expect(progress(SQUAT_GAME, { phase: 'playing', set: 2, rep: 3 }).fraction).toBe(0.75);
    expect(progress(SQUAT_GAME, { phase: 'done', set: 2, rep: 6 }).fraction).toBe(1);
    expect(progress(PUSHUP_GAME, { phase: 'playing', set: 3, rep: 9 }).fraction).toBe(1);
  });
});

describe('measured results', () => {
  it('uses only observed values, counts misses and shows the corresponding target', () => {
    const rows = measurements(PUSHUP_GAME, FAKE_REPS);
    expect(rows[0]).toMatchObject({ name: 'Elbow angle', average: '96.3°', target: '95° or less', missed: 1 });
    expect(rows[1]).toMatchObject({ average: '11.3°', missed: 1 });
    expect(rows[2]).toMatchObject({ average: '0.96 s', target: '0.9 s or more', missed: 0 });
    expect(measurements(PUSHUP_GAME, [unseen]).every(r => r.average === 'Not seen')).toBe(true);
    expect(measurements(PUSHUP_GAME, [])[0].average).toBe('Not seen');
  });

  it('shows game metrics in rule order, with no push-up hip angle for squats', () => {
    expect(measurements(SQUAT_GAME, FAKE_REPS).map(r => r.name)).toEqual(['Knee angle', 'Time down']);
    const extra = { ...PUSHUP_GAME.rules[0], is: 'atLeast' as const, value: 80 };
    const rows = measurements({ ...PUSHUP_GAME, rules: [...PUSHUP_GAME.rules, extra] }, [good]);
    expect(rows).toHaveLength(3);
    expect(rows[0].target).toBe('95° or less · 80° or more');
  });

  it('distinguishes zero from missed readings and keeps time and acceleration units', () => {
    expect(formatMetric('lowAngle', null)).toBe('Not seen');
    expect(formatMetric('headTilt', 0)).toBe('0°');
    expect(formatMetric('upMs', 800)).toBe('0.8 s');
    expect(formatMetric('downMs', 420)).toBe('0.42 s');
    expect(formatMetric('shake', 0.04)).toBe('0.04 g');
  });
});
