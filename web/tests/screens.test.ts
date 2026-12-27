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

import { BROAD_GAME, FAKE_JUMPS, HIGH_GAME } from '../src/fixtures';
import { finishLesson, LESSONS, newProgress, UNITS } from '../src/learn';
import { pathData, rewards } from '../src/screens/learning';
import { sampleMove } from '../src/screens/sample';
import { bestJump, detailMetrics, lastJump, repKey } from '../src/screens/stats';

describe('learning screens', () => {
  const now = new Date(2026, 11, 27, 12);
  it('uses the supplied order, lets optional lessons be skipped and keeps future lessons locked', () => {
    const [first, extra, next] = LESSONS;
    const units = [{ ...UNITS[0], lessons: [first, { ...extra, optional: true }, next] }];
    const start = pathData(units, newProgress(), now);
    expect(start.path[0].steps.map(s => s.status)).toEqual(['open', 'locked', 'locked']);
    const p = newProgress();
    p.lessons[first.id] = { stars: 2, best: 230, xp: 10, times: 1, lastDay: null };
    const middle = pathData(units, p, now);
    expect(middle.current?.id).toBe(next.id);
    expect(middle.path[0].steps.map(s => s.status)).toEqual(['done', 'open', 'open']);
    expect(middle.stars).toBe(2);
    p.lessons[next.id] = p.lessons[first.id];
    expect(pathData(units, p, now).current).toBeNull();
  });

  it('does not turn a missed game into a bad form score or invent XP', () => {
    const item = LESSONS[0];
    const missed = finishLesson(newProgress(), item, { ...playing, phase: 'done' }, [], now);
    expect(rewards(item.spec, [], missed.earned)).toMatchObject({ measured: false, best: null, quality: null, xp: 0 });
    expect(rewards(PUSHUP_GAME, [good])).toMatchObject({ measured: true, quality: 100, xp: null });
    expect(rewards(PUSHUP_GAME, [{ ...good, lowAngle: 170, downMs: 5, lineOff: 90 }]).quality).toBe(0);
  });

  it('keeps jump distance separate from height and ignores missing data', () => {
    expect(bestJump(BROAD_GAME.exercise, FAKE_JUMPS)).toBeNull();
    expect(bestJump(HIGH_GAME.exercise, FAKE_JUMPS)).toBe(38);
    expect(bestJump('broadjump', [...FAKE_JUMPS, { ...good, distanceCm: 164 }])).toBe(164);
    expect(lastJump('highjump', { ...playing, last: FAKE_JUMPS[1] })).toBe(31);
    expect(lastJump('highjump', { ...playing, last: FAKE_JUMPS[1], rep: 0 })).toBeNull();
    expect(formatMetric('heightCm', undefined)).toBe('Not seen');
    expect(formatMetric('flightMs', 557)).toBe('0.56 s');
    expect(detailMetrics(PUSHUP_GAME, [good])).not.toContain('heightCm');
    expect(detailMetrics(BROAD_GAME, FAKE_JUMPS)).toContain('distanceCm');
    expect(repKey(playing)).not.toBe(repKey({ ...playing, set: 2 }));
  });

  it('shows a flight and a landing for both sample jumps', () => {
    for (const exercise of ['highjump', 'broadjump'] as const) {
      const air = sampleMove(exercise, 1158);
      expect(air.footHeight).toBeCloseTo(.38, 2);
      expect(air.joints.every(Number.isFinite)).toBe(true);
      expect(sampleMove(exercise, 1800).footHeight).toBe(0);
    }
  });
});
