import { describe, expect, it } from 'vitest';
import { GameSpec, METRICS, type GameState, type Rep } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME } from '../src/fixtures';
import {
  currentLesson, DAILY_GOAL, dayOf, finishLesson, finishOwnGoal, judge, LESSONS, lessonById, levelOf, newProgress, PRACTICE_XP, readProgress,
  starsFor, statusOf, streakOn, todayOn, UNITS, type Lesson, type Progress,
} from '../src/learn';
import { Game } from '../src/app/game';
import { loadProgress, saveProgress } from '../src/learn/storage';

const DONE: GameState = { phase: 'done', set: 1, rep: 5, score: 500, streak: 5, form: 1, cue: null, last: null };
const blank: Rep = { n: 1, start: 0, bottom: 1, end: 2, seenBy: 'both', lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null };

/** Reps that meet every rule of the lesson, except the last `bad` ones, which break them all. */
function repsFor(l: Lesson, bad = 0): Rep[] {
  const n = l.spec.sets * l.spec.repsPerSet;
  return Array.from({ length: n }, (_, i) => {
    const rep = { ...blank, n: i + 1 }, good = i < n - bad;
    for (const r of l.spec.rules) rep[r.metric] = (r.is === 'atMost') === good ? r.value * 0.8 : r.value * 1.2;
    return rep;
  });
}
const at = (month: number, day: number, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute);
const play = (p: Progress, l: Lesson, now: Date, bad = 0, state = DONE) => finishLesson(p, l, state, repsFor(l, bad), now);
const [first, second] = LESSONS;

describe('lessons', () => {
  it.each(LESSONS.map((l) => [l.id, l] as const))('%s is a valid lesson', (_, l) => {
    expect(GameSpec.safeParse(l.spec).success).toBe(true);
    expect(l.spec.rules.length).toBeGreaterThan(0);
    expect(l.spec.rules.reduce((a, r) => a + r.points, 0)).toBe(100);
    for (const r of l.spec.rules) {
      expect(METRICS).toContain(r.metric);
      expect(r.cue.split(' ').length).toBeLessThanOrEqual(8);
    }
    expect(l.how.length).toBeGreaterThanOrEqual(2);
    expect(l.how.length).toBeLessThanOrEqual(3);
  });
  it('has no two lessons with the same id', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    expect(new Set(UNITS.map((u) => u.id)).size).toBe(UNITS.length);
  });
  it('only measures the body line in push-ups, where the camera can see it', () => {
    for (const l of LESSONS) if (l.spec.exercise === 'squat') expect(l.spec.rules.map((r) => r.metric)).not.toContain('lineOff');
  });
  it('says so when a lesson needs AirPods, and never makes it required', () => {
    for (const l of LESSONS) {
      const airpods = l.spec.rules.some((r) => r.metric === 'shake' || r.metric === 'headTilt');
      expect(l.needs).toBe(airpods ? 'airpods' : 'camera');
      if (airpods) { expect(l.optional).toBe(true); expect(l.how.join(' ')).toContain('AirPods'); }
    }
  });
});

describe('unlocking', () => {
  it('opens only the first lesson for a new player', () => {
    const p = newProgress();
    expect(LESSONS.map((l) => statusOf(p, l.id))).toEqual(['open', ...LESSONS.slice(1).map(() => 'locked')]);
    expect(currentLesson(p)?.id).toBe(first.id);
  });
  it('opens lessons one after the other and never needs AirPods to finish', () => {
    let p = newProgress();
    const order = LESSONS.filter((l) => !l.optional);
    order.forEach((l, i) => {
      expect(statusOf(p, l.id)).toBe('open');
      const r = play(p, l, at(3, 1));
      expect(r.earned.unlocked).toBe(order[i + 1]?.id ?? null);
      p = r.progress;
      expect(statusOf(p, l.id)).toBe('done');
    });
    expect(currentLesson(p)).toBeNull();
  });
  it('stays locked after a poor try', () => {
    const { progress, earned } = play(newProgress(), first, at(3, 1), 4);
    expect(earned.stars).toBe(0);
    expect(earned.unlocked).toBeNull();
    expect(statusOf(progress, second.id)).toBe('locked');
  });
  it('announces an unlock once', () => {
    const p = play(newProgress(), first, at(3, 1)).progress;
    expect(play(p, first, at(3, 1)).earned.unlocked).toBeNull();
  });
  it('treats an unknown lesson as locked', () => {
    expect(statusOf(newProgress(), 'nope')).toBe('locked');
    expect(lessonById('nope')).toBeNull();
  });
});

describe('stars', () => {
  it.each([[0, 3], [1, 2], [2, 1], [3, 0], [5, 0]])('%i bad reps out of 5 gives %i stars', (bad, stars) => {
    expect(play(newProgress(), first, at(3, 1), bad).earned.stars).toBe(stars);
  });
  it('goes by the flaw that a counter saw, also where no angle can be measured', () => {
    const spec = { ...PUSHUP_GAME, sets: 1, repsPerSet: 4, rules: [{ metric: 'lowAngle' as const, is: 'atMost' as const, value: 95, cue: 'Lower', points: 100 }] };
    const rep = (lowAngle: number | null, flaw?: string | null): Rep => ({ ...FAKE_REPS[0], lowAngle, flaw });
    // From the front: three clean, one half way down.
    expect(judge(spec, [rep(null, null), rep(null, null), rep(null, null), rep(null, 'Half way down')])).toMatchObject({ quality: 0.75, stars: 2 });
    // From the side: deep enough, and still not clean.
    expect(judge(spec, [rep(80, null), rep(80, null), rep(80, 'Arms not straight at the top'), rep(120, null)])).toMatchObject({ quality: 0.5 });
    // Nobody judged it.
    expect(judge(spec, [rep(null)])).toMatchObject({ quality: null, stars: 0 });
  });
  it('gives XP and the streak, and no stars, when a game only asks for a jump', () => {
    const spec = { ...PUSHUP_GAME, exercise: 'broadjump' as const, sets: 1, repsPerSet: 2, rules: [{ metric: 'distanceCm' as const, is: 'atLeast' as const, value: 1, cue: 'Jump', points: 100 }] };
    const reps = [180, 190].map((distanceCm) => ({ ...FAKE_REPS[0], distanceCm }));
    const { earned } = finishOwnGoal(newProgress(), spec, { phase: 'done', score: 200 } as GameState, reps, new Date(2026, 11, 27));
    expect(earned).toMatchObject({ measured: true, quality: null, stars: 0, streak: 1 });
    expect(earned.xp).toBeGreaterThan(0);
  });
  it('finishes by the number done, and gives stars for the clean ones only', () => {
    // Eight squats: five clean, three that were slow enough but not deep. Half marks for those would hide it.
    const spec: GameSpec = { ...PUSHUP_GAME, exercise: 'squat', sets: 1, repsPerSet: 8, rules: PUSHUP_GAME.rules.filter((r) => r.metric !== 'lineOff') }, rep = FAKE_REPS[0];
    const reps = Array.from({ length: 8 }, (_, i) => ({ ...rep, n: i + 1, end: (i + 1) * 3000, lowAngle: i < 5 ? 88 : 125 })), game = new Game(spec);
    game.tick(0);
    reps.forEach((r) => game.onRep(r));
    expect(game.state).toMatchObject({ phase: 'done', rep: 8 });
    expect(judge(spec, reps)).toMatchObject({ quality: 5 / 8, stars: 1 });
  });
  it('keeps the best result when a later try is worse', () => {
    let p = play(newProgress(), first, at(3, 1), 0, { ...DONE, score: 500 }).progress;
    p = play(p, first, at(3, 1), 4, { ...DONE, score: 100 }).progress;
    expect(starsFor(p, first.id)).toBe(3);
    expect(p.lessons[first.id].best).toBe(500);
  });
  it('does not count a value nobody measured as a mistake', () => {
    const reps = repsFor(first);
    reps[4] = { ...reps[4], lineOff: null };
    const { earned } = finishLesson(newProgress(), first, DONE, reps, at(3, 1));
    expect(earned.stars).toBe(3);
    expect(earned.xp).toBe(16);
  });
  it('gives one star at most when less than half was measured', () => {
    const reps = repsFor(first).map((r, i) => (i < 2 ? r : { ...r, lineOff: null }));
    expect(finishLesson(newProgress(), first, DONE, reps, at(3, 1)).earned.stars).toBe(1);
  });
  it('earns nothing when nothing was measured, and says why', () => {
    const p = newProgress();
    const r = finishLesson(p, first, DONE, repsFor(first).map((x) => ({ ...x, lineOff: null })), at(3, 1));
    expect(r.earned).toMatchObject({ measured: false, quality: null, stars: 0, xp: 0, streakGrew: false, unlocked: null });
    expect(r.progress).toEqual(p);
  });
  it('earns nothing when the player stops early', () => {
    const r = play(newProgress(), first, at(3, 1), 0, { ...DONE, phase: 'playing' });
    expect(r.earned).toMatchObject({ finished: false, stars: 0, xp: 0 });
    expect(r.progress).toEqual(newProgress());
  });
  it('judges the sample push-ups by hand-checked numbers', () => {
    // 5 of 10 planned reps, only the shallow one has a clear fault. Won: 100 + 100 + 80 + 20 = 300. Measured: 4 x 100 + 20 = 420. Planned: 1000.
    const r = judge(PUSHUP_GAME, FAKE_REPS);
    expect(r.quality).toBeCloseTo(300 / 420);
    expect(r.share).toBeCloseTo(0.3);
    expect(r.stars).toBe(1);
  });
});

describe('XP', () => {
  it('pays in full once, then a little once a day', () => {
    let r = play(newProgress(), first, at(3, 1));
    expect(r.earned.xp).toBe(first.xp);
    r = play(r.progress, first, at(3, 1));
    expect(r.earned.xp).toBe(0);
    r = play(r.progress, first, at(3, 2));
    expect(r.earned.xp).toBe(PRACTICE_XP);
    for (let i = 0; i < 20; i++) r = play(r.progress, first, at(3, 2));
    expect(r.progress.xp).toBe(first.xp + PRACTICE_XP);
  });
  it('pays the difference for beating your best', () => {
    const r = play(newProgress(), first, at(3, 1), 2);
    expect(r.earned.xp).toBe(12);
    expect(play(r.progress, first, at(3, 1)).earned.xp).toBe(first.xp - 12);
  });
  it('goes up a level and says so', () => {
    expect([0, 39, 40, 99, 100, 180].map((x) => levelOf(x).level)).toEqual([1, 1, 2, 2, 3, 4]);
    const r = play({ ...newProgress(), xp: 30 }, first, at(3, 1));
    expect(r.earned).toMatchObject({ level: 2, leveledUp: true });
  });
  it('counts today’s goal, says once when it is reached, and starts over the next day', () => {
    let r = play(newProgress(), first, at(3, 1));
    expect(r.earned.dailyGoalReached).toBe(false);
    r = play(r.progress, second, at(3, 1));
    expect(r.earned.dailyGoalReached).toBe(true);
    expect(todayOn(r.progress, at(3, 1))).toEqual({ xp: 40, goal: DAILY_GOAL, reached: true });
    expect(todayOn(r.progress, at(3, 2)).xp).toBe(0);
    expect(play(r.progress, LESSONS[2], at(3, 1)).earned.dailyGoalReached).toBe(false);
  });
  it('pays for your own goal each day, without unlocking anything', () => {
    const good = Array.from({ length: 10 }, () => FAKE_REPS[0]);
    let r = finishOwnGoal(newProgress(), PUSHUP_GAME, DONE, good, at(3, 1));
    expect(r.earned).toMatchObject({ xp: 20, stars: 3, streak: 1, unlocked: null });
    expect(statusOf(r.progress, second.id)).toBe('locked');
    r = finishOwnGoal(r.progress, PUSHUP_GAME, DONE, good, at(3, 1));
    expect(r.earned.xp).toBe(0);
    expect(finishOwnGoal(r.progress, PUSHUP_GAME, DONE, good, at(3, 2)).earned.xp).toBe(20);
  });
  it('does not change the progress it was given', () => {
    const p = play(newProgress(), first, at(3, 1)).progress, copy = structuredClone(p);
    play(p, second, at(3, 2));
    expect(p).toEqual(copy);
  });
});

describe('daily streak', () => {
  const days = (...when: Date[]) => when.reduce((p, now) => play(p, first, now).progress, newProgress());
  it('counts two lessons in one day once', () => {
    const p = days(at(3, 1, 8), at(3, 1, 20));
    expect(p.streak).toBe(1);
    expect(play(p, second, at(3, 1, 21)).earned.streakGrew).toBe(false);
  });
  it('grows from a minute before midnight to a minute after', () => {
    expect(days(at(3, 1, 23, 59), at(3, 2, 0, 1)).streak).toBe(2);
  });
  it('grows over the end of a month, a year and a clock change', () => {
    expect(days(at(1, 31), at(2, 1)).streak).toBe(2);
    expect(days(new Date(2026, 11, 31, 22), new Date(2027, 0, 1, 7)).streak).toBe(2);
    expect(days(at(3, 7, 23), at(3, 8, 23), at(3, 9, 0, 5)).streak).toBe(3);
    expect(days(at(10, 31, 23), at(11, 1, 23), at(11, 2, 0, 5)).streak).toBe(3);
  });
  it('starts over after a missed day but remembers the best', () => {
    const p = days(at(3, 1), at(3, 2), at(3, 3), at(3, 5));
    expect(p.streak).toBe(1);
    expect(p.bestStreak).toBe(3);
  });
  it('shows yesterday’s streak until the day is over', () => {
    const p = days(at(3, 1), at(3, 2));
    expect(streakOn(p, at(3, 2))).toEqual({ days: 2, doneToday: true });
    expect(streakOn(p, at(3, 3, 23, 59))).toEqual({ days: 2, doneToday: false });
    expect(streakOn(p, at(3, 4))).toEqual({ days: 0, doneToday: false });
    expect(streakOn(newProgress(), at(3, 4))).toEqual({ days: 0, doneToday: false });
  });
  it('is not broken or grown by a clock set back', () => {
    const p = days(at(3, 5), at(3, 6), at(3, 4));
    expect(p.streak).toBe(2);
    expect(p.lastDay).toBe(dayOf(at(3, 6)));
  });
});

describe('saving', () => {
  const store = (text: string | null = null) => { let v = text; return { getItem: () => v, setItem: (_: string, x: string) => { v = x; } }; };
  it('comes back the same', () => {
    const s = store(), p = play(newProgress(), first, at(3, 1)).progress;
    expect(saveProgress(p, s)).toBe(true);
    expect(loadProgress(s)).toEqual(p);
  });
  it.each([
    ['nothing saved', null], ['broken text', '{"xp":'], ['another kind of data', '[1,2]'], ['another version', JSON.stringify({ ...newProgress(), version: 2 })],
    ['a negative XP', JSON.stringify({ ...newProgress(), xp: -5 })], ['a bad day', JSON.stringify({ ...newProgress(), lastDay: 'yesterday' })],
    ['nine stars', JSON.stringify({ ...newProgress(), lessons: { [first.id]: { stars: 9, best: 0, xp: 0, times: 1, lastDay: null } } })],
  ])('starts fresh with %s', (_, text) => {
    expect(loadProgress(store(text))).toEqual(newProgress());
    expect(readProgress(text)).toEqual(newProgress());
  });
  it('reads back text the phone saved itself', () => {
    const p = play(newProgress(), first, at(3, 1)).progress;
    expect(readProgress(JSON.stringify(p))).toEqual(p);
  });
  it('keeps going when the browser will not save or load', () => {
    const broken = { getItem: () => { throw new Error('off'); }, setItem: () => { throw new Error('full'); } };
    expect(loadProgress(broken)).toEqual(newProgress());
    expect(saveProgress(newProgress(), broken)).toBe(false);
    expect(loadProgress()).toEqual(newProgress());
  });
});
