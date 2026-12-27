import { describe, expect, it } from 'vitest';
import { Session } from '../src/app/session';
import type { GameState } from '../src/contract';
import type { Mark } from '../src/course';
import { next } from '../server/goal/plan';
import { WORDS } from '../server/goal/words';
import { savedPath } from '../src/goal';
import { finishLesson, newProgress, passOver, readProgress, streakOn, type Progress, UNITS } from '../src/learn';
import { dayPlan, type DaysPath, madeUpTries, recordOf, samplePlayer, startDays, tickWarmUp } from '../src/learn/days';
import { daysBetween, KINDS } from '../src/learn/schedule';
import { SPORTS } from '../src/sports';

const day = (n: number) => new Date(2026, 11, 26 + n, 16), over = { phase: 'done', score: 100 } as GameState;
const path = savedPath('Add 10 cm to my broad jump', '', 'days-1');
const begin = (p: DaysPath = path) => startDays(newProgress(), p, day(1));
/** Does the next step, with so many good tries. */
function step(p: Progress, now: Date, good = 3, on: DaysPath = path): Progress {
  const plan = dayPlan(on, p, now), l = on.lessons.find((x) => x.id === plan.today.step?.lesson);
  return l ? finishLesson(p, l, over, madeUpTries(l, good, 200), now).progress : tickWarmUp(p, plan, now);
}
function wholeDay(p: Progress, now: Date, good = 3, on: DaysPath = path): Progress {
  for (let i = 0; i < 6 && dayPlan(on, p, now).today.step; i++) p = step(p, now, good, on);
  return p;
}
const focus = (p: Progress, now: Date, n: number, on: DaysPath = path) => dayPlan(on, p, now).days[n - 1].steps.find((s) => s.kind === 'lesson');

describe('the 14 days', () => {
  it.each<[string, DaysPath]>([['a jump', path], ['a high jump', savedPath('jump higher')], ['push-ups', savedPath('20 push-ups')], ['sore knees', savedPath('my knee hurts')], ['boxing', SPORTS.find(s => s.id === 'boxing')!], ['a library unit', UNITS[0]]])('are whole for %s', (_, on) => {
    const plan = dayPlan(on, begin(on), day(1));
    expect(plan.days.map((d) => d.n)).toEqual(KINDS.map((_, i) => i + 1));
    for (const d of plan.days) {
      expect(d.name.split(' ').length, d.name).toBeLessThanOrEqual(7);
      for (const text of [d.name, d.purpose, d.because, ...d.steps.flatMap((s) => [s.name, s.because, ...s.how])]) { expect(text).toBeTruthy(); expect(text).not.toMatch(/undefined|null|NaN/); }
      if (d.rest) { expect(d.steps).toEqual([]); continue; }
      expect(d.steps.length).toBeGreaterThanOrEqual(2); expect(d.steps.length).toBeLessThanOrEqual(4);
      expect(d.minutes, `day ${d.n}`).toBeGreaterThanOrEqual(6); expect(d.minutes, `day ${d.n}`).toBeLessThanOrEqual(12);
    }
    expect(plan.levels.length).toBeGreaterThanOrEqual(5); expect(plan.levels.length).toBeLessThanOrEqual(7);
    expect(plan.today.goals).toHaveLength(3);
  });
  it('tests on day 1, 7 and 14, and leaves two days between full jumps', () => {
    const full = KINDS.flatMap((k, i) => (k === 'test' || k === 'train' ? [i + 1] : []));
    expect(KINDS.flatMap((k, i) => (k === 'test' ? [i + 1] : []))).toEqual([1, 7, 14]);
    expect(full.length).toBeGreaterThan(4);
    full.slice(1).forEach((n, i) => expect(n - full[i]).toBeGreaterThanOrEqual(3));
  });
  it('does not ask for the first look twice', () => {
    const seen = savedPath('jump further', '', 'seen', { exercise: 'broadjump', jumps: [{ cm: 203, numbers: { armSwing: 20 }, note: null }] }), plan = dayPlan(seen, begin(seen), day(1));
    expect(plan.days[0].steps.map((s) => [s.kind, s.done])).toEqual([['test', true], ['warmup', false], ['lesson', false]]);
    expect(plan).toMatchObject({ firstCm: 203, bestCm: 203 });
    expect(plan.days[0].cm).toBe(203);
    expect(plan.saw.join()).toContain('20°');
    expect(dayPlan(path, begin(), day(1)).saw).toEqual([]);
  });
});

describe('what the first look showed', () => {
  const plan = savedPath('jump further', '', 'saw', { exercise: 'broadjump', jumps: [{ cm: 203, numbers: { armSwing: 20 }, note: null }] });
  /** The line for a plan whose first lesson has this reason. */
  const line = (because: string, skill = 'arms') => dayPlan({ ...plan, lessons: [{ ...plan.lessons[0], skill, because }, plan.lessons.at(-1)!] }, newProgress(), day(1)).saw[0];
  it.each(Object.entries(WORDS).flatMap(([skill, w]) => (w.seen ? [[skill, w.seen(148, 157)] as const] : [])))('fits on one line with both numbers: %s', (skill, seen) => {
    const short = line(`In your second jump ${seen}.`, skill);
    expect(short).toContain('148°'); expect(short).toContain('157°'); expect(short.length).toBeLessThan(48); expect(short).not.toMatch(/\.$|this lesson/);
  });
  it('the lesson keeps the whole sentence', () => {
    expect(dayPlan(plan, begin(plan), day(1)).saw[0]).toBe('Your arms went back 20°, aim for 41°');
    expect(focus(begin(plan), day(1), 1, plan)!.because).toBe('In your first jump your arms went back 20°, and this lesson asks for 41°.');
  });
  it.each([
    ['your hands stop at your hips', 'Your hands stop at your hips'],
    ['your arms hang down beside your legs as you leave the floor', 'Your arms hang down beside your legs'],
    ['your hands only get as far back as your hips while you bend your knees', 'Your hands only get as far back as your hips'],
    // Without its end it would say something else, so only the topic is left.
    ['your arms stop swinging before your feet have left the ground', 'Astra wants you to work on the arm swing'],
    ['your hands go up only about as high as the bottom of your chin', 'Astra wants you to work on the arm swing'],
  ])('Astra: %s', (said, short) => { expect(line(`In your first jump ${said}.`)).toBe(short); expect(short.length).toBeLessThan(48); });
  it('says what was good, and leaves out what is not from the first look', () => {
    expect(line('Your first jump had this already. Now make it a habit.')).toBe('The arm swing was good already');
    expect(line('Astra saw this in your first jump.')).toBe('Astra wants you to work on the arm swing');
    for (const later of ['Something bigger showed up: your hands stop at your hips.', 'This one did not work earlier, so it gets a second chance.', 'You know this one by now, so the bar is a little higher.', plan.lessons[0].spec.why]) expect(line(later)).toBeUndefined();
  });
});

describe('the plan changes with the results', () => {
  it('gives one next step until the day is done', () => {
    let p = begin(); const kinds: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) { kinds.push(dayPlan(path, p, day(1)).today.step?.kind); p = step(p, day(1)); }
    expect(kinds).toEqual(['warmup', 'test', 'lesson', undefined]);
    expect(dayPlan(path, p, day(1)).today).toMatchObject({ finished: true, day: { n: 1, state: 'done' }, tomorrow: { n: 2, date: '2026-12-28' } });
  });
  it('a fault that is fixed drops out', () => {
    const p = wholeDay(begin(), day(1), 3), first = focus(begin(), day(1), 1)!.lesson;
    const later = dayPlan(path, p, day(1)).days.slice(1).flatMap((d) => d.steps.filter((s) => s.kind === 'lesson').map((s) => s.lesson));
    expect(later).not.toContain(first);
  });
  it('one that stays comes back the next training day, then in another form, then gets a break', () => {
    let p = wholeDay(begin(), day(1), 0); const id = focus(p, day(1), 1)!.lesson, one = focus(p, day(2), 2)!;
    expect(one.lesson).toBe(id); expect(one.how[0]).toMatch(/half power/i);
    p = wholeDay(p, day(2), 0);
    expect(focus(p, day(4), 4)).toMatchObject({ lesson: id, how: [expect.stringContaining('First two tries'), expect.anything(), expect.anything()] });
    p = wholeDay(p, day(4), 0);
    expect(focus(p, day(6), 6)!.lesson).not.toBe(id);
  });
  it('keeps the past when the path gets a new lesson in front', () => {
    const p = wholeDay(begin(), day(1)), extra = { ...path.lessons[0], id: 'new', skill: 'dip' }, more = { ...path, lessons: [extra, ...path.lessons] };
    const plan = dayPlan(more, startDays(p, more, day(2)), day(2));
    expect(plan.days[0].state).toBe('done');
    expect(plan.days.flatMap((d) => d.steps).some((s) => s.lesson === 'new')).toBe(true);
  });
  it('goes on when the camera could measure nothing, and takes a second go that worked', () => {
    let p = step(begin(), day(1)); const id = dayPlan(path, p, day(1)).today.step!.lesson!, l = path.lessons.find((x) => x.id === id)!;
    p = passOver(p, id, day(1));
    expect(dayPlan(path, p, day(1)).today.step!.lesson).not.toBe(id);
    p = finishLesson(step(p, day(1)), l, over, madeUpTries(l, 2, 200), day(1)).progress;
    expect(dayPlan(path, p, day(1)).days[0]).toMatchObject({ state: 'done', steps: [{}, { good: 2 }, {}] });
  });
  it('stays whole when the plan itself changes after every game, however the games go', () => {
    let seed = 7; const luck = () => (seed = (seed * 16807) % 2147483647) / 2147483647, notes = [null, { clear: true, fix: 'Your hands stop at your hips.', cue: 'Hands far back' }, { clear: true, fix: 'You land on stiff knees.', cue: 'Land soft' }];
    for (let run = 0; run < 12; run++) {
      let on = savedPath(run % 3 ? 'Add 10 cm to my broad jump' : '20 push-ups', '', `run-${run}`), p = startDays(newProgress(), on, day(1)), n = 1, games = 0;
      for (; n < 60 && dayPlan(on, p, day(n)).days.some((d) => d.state !== 'done'); n += luck() < 0.2 ? 3 : 1) for (let i = 0; i < 6; i++) {
        const plan = dayPlan(on, p, day(n)), s = plan.today.step, l = on.lessons.find((x) => x.id === s?.lesson);
        if (!s) break;
        if (s.lesson && !l) throw new Error(`no lesson ${s.lesson}`);
        if (!l) { p = tickWarmUp(p, plan, day(n)); continue; }
        const end = finishLesson(p, l, over, madeUpTries(l, Math.floor(luck() * 4), 180 + luck() * 30), day(n)); games++;
        on = next(on, { lesson: l.id, stars: end.earned.stars, measured: true, note: notes[Math.floor(luck() * 3)] }).plan;
        p = startDays(end.progress, on, day(n));
        const after = dayPlan(on, p, day(n)), now = after.days[plan.today.day!.n - 1];
        expect(now.steps.map((x) => x.id)).toEqual(plan.today.day!.steps.map((x) => x.id));
        expect(now.steps.filter((x) => x.done).length).toBeGreaterThan(plan.today.day!.steps.filter((x) => x.done).length);
        expect(JSON.stringify(after)).not.toMatch(/undefined|NaN/);
      }
      expect(games, `run ${run}`).toBe(13);
      expect(n, `run ${run}`).toBeLessThan(60);
    }
  });
});

it('the game opens the test on day 1, which would be locked on a plain path', () => {
  const open = (progress: Progress) => { const s = new Session({ progress, lessons: path.lessons, save: () => true }); s.choose(path.lessons.at(-1)!.id); return s.state.phase; };
  expect([open(newProgress()), open(begin())]).toEqual(['home', 'lesson']);
});

describe('a missed day', () => {
  it('moves the plan and loses nothing', () => {
    const p = wholeDay(begin(), day(1)), plan = dayPlan(path, p, day(9));
    expect(plan.today.day).toMatchObject({ n: 2, date: '2027-01-04', state: 'today' });
    expect(plan.today.line).toContain('nothing is lost');
    expect(plan.days[13].date).toBe('2027-01-16');
  });
  it('a planned rest day keeps the streak, and one miss a week is free', () => {
    let p = wholeDay(wholeDay(begin(), day(1)), day(2));
    expect(streakOn(p, day(3)).days).toBe(2);
    expect(streakOn(p, day(4)).days).toBe(2);
    expect(streakOn(p, day(5)).days).toBe(2);
    expect(streakOn(p, day(6)).days).toBe(0);
    p = wholeDay(p, day(5));
    expect(p).toMatchObject({ streak: 3, days: { free: '2026-12-30' } });
    // Next training is two days later. The free miss is used up for this week.
    expect(streakOn(p, day(7)).days).toBe(3);
    expect(streakOn(p, day(8)).days).toBe(0);
  });
  it('practice on a rest day does not grow the streak and does not break it', () => {
    const p = wholeDay(wholeDay(begin(), day(1)), day(2)), l = path.lessons[0];
    const after = finishLesson(p, l, over, madeUpTries(l, 3, 200), day(3));
    expect(after.earned).toMatchObject({ streakGrew: false, streak: 2 });
    expect(wholeDay(after.progress, day(4)).streak).toBe(3);
  });
});

describe('what training earns', () => {
  it('pays for finished tries, more for a fixed fault, and only once', () => {
    let p = step(step(begin(), day(1)), day(1)); const before = p.xp, l = path.lessons.find((x) => x.id === dayPlan(path, p, day(1)).today.step!.lesson)!;
    p = finishLesson(p, l, over, madeUpTries(l, 3, 200), day(1)).progress;
    expect(p.xp - before).toBe(l.xp + 3 * 2 + 25);
    expect(finishLesson(p, l, over, madeUpTries(l, 3, 200), day(1)).earned.xp).toBe(0);
  });
  it('a warm-up pays nothing', () => expect(step(begin(), day(1)).xp).toBe(0));
  it('a badge needs a measurement', () => {
    expect(dayPlan(path, begin(), day(1)).badges).toEqual([]);
    expect(dayPlan(path, begin(), day(1)).level).toBeNull();
  });
  it('a record is only sure past the error of both jumps', () => {
    const m = (cm: number): Mark => ({ day: '2026-12-27', exercise: 'broadjump', cm, error: 5 });
    expect(recordOf([m(200)], 'broadjump')).toBeNull();
    expect(recordOf([m(200), m(199)], 'broadjump')).toBeNull();
    expect(recordOf([m(200), m(204)], 'broadjump')).toMatchObject({ past: 4, sure: false });
    expect(recordOf([m(200), m(212)], 'broadjump')).toMatchObject({ past: 12, sure: true });
  });
});

describe('keeping it', () => {
  it('survives a reload, and what was saved before still opens', () => {
    const p = wholeDay(begin(), day(1));
    expect(readProgress(JSON.stringify(p))).toEqual(p);
    const old = { ...newProgress(), xp: 90, streak: 2, lastDay: '2026-12-26' };
    expect(readProgress(JSON.stringify(old))).toMatchObject({ xp: 90, streak: 2 });
    expect(readProgress(JSON.stringify({ ...old, days: { broken: true } }))).toMatchObject({ xp: 90, streak: 2 });
  });
  it('starts a new path once, and does not start over when it is set again', () => {
    const p = wholeDay(begin(), day(1));
    expect(startDays(p, path, day(2)).days!.log).toHaveLength(3);
    expect(startDays(p, { ...path, id: 'other' }, day(2))).toMatchObject({ xp: p.xp, days: { start: '2026-12-28', log: [] } });
  });
  it('ends after day 14', () => {
    let p = begin();
    for (let n = 1; n <= 14; n++) p = wholeDay(p, day(n));
    const plan = dayPlan(path, p, day(15));
    expect(plan.days.every((d) => d.state === 'done')).toBe(true);
    expect(plan.today).toMatchObject({ day: null, step: null, goals: [] });
    expect(p.streak).toBe(KINDS.filter((k) => k !== 'rest').length);
  });
});

it('the made-up player is on day 6 and says so', () => {
  const s = samplePlayer(day(1)), plan = dayPlan(s.path, s.progress, day(1), s.marks);
  expect(plan).toMatchObject({ madeUp: true, firstCm: 198, goalCm: 208, today: { day: { n: 6 }, streak: 3, tomorrow: { n: 7, kind: 'test' } } });
  expect(plan.days.slice(0, 5).every((d) => d.state === 'done')).toBe(true);
  expect(plan.saw).toHaveLength(3);
  for (const s of plan.saw) expect(s.length, s).toBeLessThan(48);
  expect(daysBetween(plan.days[0].date, plan.days[5].date)).toBe(5);
});
