import { describe, expect, it } from 'vitest';
import { barFor, DRILLS, drillOf, isDrill, moveOf, passDrill, type DrillId } from '../server/goal/drills';
import { line, wantsMix, WRITTEN } from '../server/goal/mix';
import { buildPath, GoalPath, type RawPath } from '../server/goal/path';
import { next, type Result } from '../server/goal/plan';
import { savedPath } from '../server/goal/saved';
import type { Saw } from '../server/goal/saw';
import { planPath } from '../server/path';
import { assess } from '../src/screens/stats';
import { type Demo, DEMOS, filmOf } from '../src/arena/demos';
import { DRILL_DEMOS } from '../src/drill-demos';
import { shotTrack } from '../src/arena/tracks';
import type { Rep } from '../src/contract';
import { HOLD_PIECE, MoveCounter } from '../src/moves';

/** Paths for a sport or a way to move: different exercises that fit, and never a word about what we cannot do. */

const GOALS = ['running', 'run faster', 'train for a marathon', 'basketball', 'kick higher', 'dance', 'tennis serve', 'lose weight', 'soccer', 'volleyball', 'skiing', 'surfing', 'boxing', 'throw further', 'stronger legs', 'get better at sports', 'I want to feel good'];
const kind = (l: GoalPath['lessons'][number]) => l.spec.move?.name ?? l.spec.exercise;
const NEVER = /no path|closest we have|cannot|can't|unfortunately|sorry|outside|undefined|NaN|heal|prevent|injur|\bsafe|calor/i;

function check(p: GoalPath) {
  expect(GoalPath.parse(p)).toEqual(p);
  expect(p.lessons.length).toBeGreaterThanOrEqual(5);
  expect(p.lessons.length).toBeLessThanOrEqual(7);
  expect(new Set(p.lessons.map(kind)).size).toBeGreaterThanOrEqual(3);
  const body = p.lessons.slice(0, -1);
  body.forEach((l, i) => { if (i) expect([p.goal, kind(l)]).not.toEqual([p.goal, kind(body[i - 1]!)]); });
  expect(p.lessons.at(-1)!.title).toMatch(/^Best (jump|set)$/);
  expect(new Set(p.lessons.map((l) => l.title)).size).toBe(p.lessons.length);
  for (const l of p.lessons) {
    expect(l.title.split(/\s+/).length).toBeLessThanOrEqual(6);
    expect(l.because!.length).toBeGreaterThan(10);
    expect(l.tries).toBe(l.spec.sets * l.spec.repsPerSet);
    expect(l.spec.rules.reduce((a, r) => a + r.points, 0)).toBe(100);
    expect(!!l.spec.move).toBe(isDrill(l.skill));
  }
  expect(JSON.stringify({ ...p, goal: '', lessons: p.lessons.map((l) => ({ ...l, spec: { ...l.spec, goal: '' } })) })).not.toMatch(NEVER);
  expect(p.next).toEqual({ lesson: p.lessons[0]!.id, because: p.lessons[0]!.because, minutes: p.lessons[0]!.minutes });
}
const names = (p: GoalPath) => p.lessons.map(kind);
const RAW: RawPath = { player: 'regular', exercise: 'highjump', skills: ['legs', 'dip', 'landing'], testReps: 3, title: 'Light on your feet', gives: 'Fencing is quick steps and one long lunge, so you train your feet, each leg alone and your push.',
  mix: [{ exercise: 'lunge', because: 'This is your attack, without the sword.' }, { exercise: 'running', because: 'Quick feet close the distance before they see it.' }, { exercise: 'highjump', because: 'Your back leg throws you forward.' }, { exercise: 'plank', because: 'A still middle keeps your point on the target.' }] };

describe('a goal that is a sport', () => {
  it.each(GOALS)('%s has three different exercises or more', (goal) => check(savedPath(goal)));
  it('has the exercises that fit', () => {
    expect(names(savedPath('running'))).toEqual(['Running on the spot', 'Lunge', 'broadjump', 'Plank', 'Running on the spot', 'broadjump']);
    expect(names(savedPath('basketball'))).toEqual(['highjump', 'Basketball shot', 'Dribble', 'squat', 'Basketball shot', 'highjump']);
    expect(names(savedPath('kick higher'))).toEqual(['Balance on one leg', 'Leg raise', 'Lunge', 'Side plank', 'Balance on one leg', 'Leg raise']);
    expect(names(savedPath('tennis serve'))).toEqual(['Overhead throw', 'highjump', 'Plank', 'pushup', 'Overhead throw', 'highjump']);
  });
  it('starts with what the player gets', () => {
    expect(savedPath('running').why).toMatch(/^Running is a row of small jumps/);
    for (const w of WRITTEN) for (const said of [w.gives, ...w.mix.map((m) => m[1])]) { expect([said, NEVER.test(said)]).toEqual([said, false]); expect(said.length).toBeLessThanOrEqual(190); }
  });
  it('leaves our own movements alone', () => {
    for (const g of ['jump higher', 'improve my broad jump', 'dunk by summer', 'jump higher for basketball', 'more push-ups', 'softer landings', 'back squat', '']) expect([g, wantsMix(g)]).toEqual([g, false]);
    expect(new Set(savedPath('jump higher').lessons.map((l) => l.spec.move)).size).toBe(1);
    expect(savedPath('improve my jump shot').title).toBe('Better at basketball');
    // Pain comes before any sport.
    expect(savedPath('running, but my knees hurt')).toMatchObject({ title: 'Small and easy', exercise: 'pushup' });
  });
  it('does not wait for the small model, which knows no sports', async () => {
    const p = await planPath('running', () => {}, undefined, async () => { throw new Error('must not start'); });
    expect(p.source).toBe('saved');
    check(p);
  });
});

describe('what Astra chose for a sport', () => {
  const build = (raw: RawPath, goal = 'fencing', saw: Saw | null = null) => buildPath(raw, goal, 'p', true, 'codex', undefined, saw)!;
  it('is used, with her words', () => {
    const { path, fixes } = build(RAW);
    check(path);
    expect([fixes, path.title, names(path)]).toEqual([[], 'Light on your feet', ['Lunge', 'Running on the spot', 'highjump', 'Plank', 'highjump']]);
    expect(path.why).toMatch(/^Fencing is quick steps/);
    expect(path.lessons[0]!.because).toBe('This is your attack, without the sword.');
    expect(buildPath(RAW, 'fencing', 'p', false)).toBeNull();
  });
  it('is replaced when it is one exercise again and again, or something we do not have', () => {
    for (const mix of [[], [{ exercise: 'squat' }, { exercise: 'squat' }, { exercise: 'squat' }, { exercise: 'squat' }], [{ exercise: 'fly' }, { exercise: 'constructor' }], [{ exercise: 'lunge' }, { exercise: 'plank' }], null, [null]] as RawPath['mix'][]) {
      const { path } = build({ ...RAW, mix }, 'running');
      check(path);
      expect(names(path)[0]).toBe('Running on the spot');
    }
  });
  it('is left as one movement when she reads a jump in words we do not know', () => {
    expect(new Set(build({ ...RAW, mix: [], gives: '' }, 'أريد أن أقفز').path.lessons.map(kind))).toEqual(new Set(['highjump']));
  });
  it('gets our words where hers promise, excuse or make no sentence', () => {
    for (const bad of ['The camera cannot follow you outside, so squat.', 'This burns 300 calories a minute.', 'You will lose weight fast with this one.', 'It protects your knees from pain.', 'Studies show that this one works.', 'ok', 'See https://example.com for more of it.', 'x'.repeat(300), null, 7]) expect([bad, line(bad, 110)]).toEqual([bad, null]);
    const { path } = build({ ...RAW, gives: 'There is no path for fencing, so this is the closest.', mix: RAW.mix!.map((m) => ({ ...m, because: 'We cannot measure this, sorry.' })) });
    check(path);
    expect(path.lessons[0]!.because).toBe(drillOf('lunge').gives);
  });
  it('starts with the jump that fell short in the first look', () => {
    const saw: Saw = { exercise: 'broadjump', jumps: [{ cm: 203, numbers: { armSwing: 12, extendAngle: 168, landAngle: 95, lowAngle: 88, takeoffAngle: 38 }, note: null }] };
    const { path } = build({ ...RAW, exercise: 'broadjump' }, 'running', saw);
    check(path);
    expect([path.exercise, path.firstCm, path.lessons[0]!.skill, path.goalLine, path.basis]).toEqual(['broadjump', 203, 'arms', 'Further than 2.03 m', 'measured']);
    expect(path.why).not.toMatch(/goal alone/);
  });
});

describe('a movement from the library as a lesson', () => {
  const ids = Object.keys(DRILLS) as DrillId[];
  /** A good shot from start to end, then a short wait. */
  const shot = (who: string): Demo => { const s = shotTrack(who), ms = s.to - s.from; return { long: (ms + 600) / 1000, pose: (t) => s.at(s.from + Math.min(t * 1000, ms)).pose }; };
  /** The example athlete does it, and the app counts it like a real player. */
  function played(id: DrillId): Rep[] {
    const m = moveOf(id), counter = new MoveCounter(m), own = DRILL_DEMOS[m.name], demo = own ?? DEMOS[id]!, { tries } = drillOf(id), reps: Rep[] = [];
    for (const f of filmOf(demo, m.kind === 'hold' ? Math.ceil(((tries + 1) * HOLD_PIECE) / 1000 / demo.long) : tries + 2, m.view === 'side' && id !== 'balance', 30)) { const r = counter.push(f); if (r && reps.length < tries) reps.push(r); }
    return reps;
  }
  it.each(ids)('%s is counted and can be passed, also at the higher bar', (id) => {
    const reps = played(id);
    expect([id, reps.length]).toEqual([id, drillOf(id).tries]);
    for (const up of [-2, -1, 0, 1]) expect([id, up, reps.filter((r) => assess(barFor(id, up), r).outcome === 'good').length >= reps.length / 2]).toEqual([id, up, true]);
  });
  it.each(ids)('%s gets easier step by step', (id) => {
    const limit = (up: number) => { const r = barFor(id, up)[0]!; return r.is === 'atMost' ? r.value : -r.value; };
    expect([limit(-2) > limit(-1), limit(-1) > limit(0), limit(0) > limit(1)]).toEqual([true, true, true]);
  });
  it('counts one shot once, whoever shoots, and a dribble once', () => {
    for (const who of ['klay', 'ray', 'steph', 'kd', 'kobe']) { const c = new MoveCounter(moveOf('shot')); expect([who, filmOf(shot(who), 6, true, 30).filter((f) => c.push(f)).length]).toEqual([who, 6]); }
    const c = new MoveCounter(moveOf('dribble')), ten = filmOf(DEMOS.pound!, 11, true, 30);
    expect(Math.abs(ten.filter((f) => c.push(f)).length - 22)).toBeLessThanOrEqual(1);
    for (const id of ['squat', 'highjump']) { const d = new MoveCounter(moveOf('dribble')); expect([id, filmOf(DEMOS[id]!, 4, true, 30).filter((f) => d.push(f)).length]).toEqual([id, 0]); }
    // Two legs on the floor are no balance on one leg.
    const b = new MoveCounter(moveOf('balance')), still = filmOf(DEMOS.squat!, 1, true, 30)[0]!;
    expect(Array.from({ length: 450 }, (_, i) => b.push({ ...still, t: i * 33 })).filter(Boolean)).toEqual([]);
  });
  it('says seconds for a hold and steps for a run', () => {
    expect(passDrill('plank', 3)).toBe('10 of 15 seconds with your body in one line');
    expect(passDrill('running', 10)).toBe('10 of 20 steps with a knee that comes up');
  });
});

describe('what comes next in a sport', () => {
  const miss = (lesson: string): Result => ({ lesson, stars: 0, measured: true }), pass = (lesson: string): Result => ({ lesson, stars: 2, measured: true });
  it('makes a missed exercise easier, then goes on to something else', () => {
    const p = savedPath('running'), one = next(p, miss(p.lessons[0]!.id)), two = next(one.plan, miss(p.lessons[0]!.id)), three = next(two.plan, miss(p.lessons[0]!.id));
    expect([one.lesson!.title, one.lesson!.spec.rules[0]!.value, one.lesson!.tries, one.lesson!.pass]).toEqual(['March, then run', 132, 5, '6 of 10 steps with a knee that comes up']);
    expect([two.lesson!.easier, two.lesson!.spec.rules[0]!.value]).toEqual([2, 138]);
    expect(kind(three.lesson!)).toBe('Lunge');
  });
  it('ends, whatever happens, and never repeats an exercise that was just passed', { timeout: 60_000 }, () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let walk = 0; walk < 2 * GOALS.length; walk++) {
      let plan = savedPath(GOALS[walk % GOALS.length]!), steps = 0, before = '';
      while (plan.next && steps++ < 60) {
        const now = plan.lessons.find((l) => l.id === plan.next!.lesson)!, ok = random() < 0.6;
        if (now !== plan.lessons.at(-1)) expect(kind(now)).not.toBe(before);
        const s = next(plan, ok ? pass(now.id) : miss(now.id));
        expect(GoalPath.parse(s.plan)).toEqual(s.plan);
        before = ok ? kind(now) : '';
        plan = s.plan;
      }
      expect([plan.goal, plan.next]).toEqual([plan.goal, null]);
    }
  });
});
