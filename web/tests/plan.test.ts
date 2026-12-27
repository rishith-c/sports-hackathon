import { describe, expect, it } from 'vitest';
import { buildPath, GoalPath, type RawPath } from '../server/goal/path';
import { next, type Result } from '../server/goal/plan';
import { savedPath } from '../server/goal/saved';
import { faultIn, goalLine, readSaw, type Saw, shortfall } from '../server/goal/saw';
import { SKILLS, type SkillId } from '../server/goal/skills';
import { WORDS } from '../server/goal/words';

const RAW: RawPath = { player: 'regular', exercise: 'broadjump', skills: ['landing', 'legs', 'angle'], testReps: 3, title: 'Jump further', reps: 3, restSeconds: 45, evidence: ['arms-far'] };
const note = (fix: string, cue = 'Next one') => ({ clear: true, fix, cue });
const HANDS = 'Your hands stop at your face, so throw your fingertips at the far wall.';
const UP = 'You leave the ground straight up, so lean out and jump at the far wall.';
const saw = (...jumps: Partial<Saw['jumps'][number]>[]): Saw => readSaw({ exercise: 'broadjump', jumps: jumps.map((j) => ({ cm: null, numbers: {}, ...j })) })!;
const make = (looked: Saw | null = null, goal = 'add 10 cm to my broad jump', raw = RAW) => buildPath(raw, goal, 'p', true, 'codex', undefined, looked)!.path;
const LOOK = saw({ cm: 196, note: note(HANDS) }, { cm: 203.4, numbers: { armSwing: 20, extendAngle: 170 }, note: note(HANDS) }, { cm: 199 });

/** What must be true of every plan, before and after next(). */
function sound(p: GoalPath) {
  expect(GoalPath.parse(p)).toEqual(p);
  expect(p.lessons.length).toBeGreaterThanOrEqual(5);
  expect(p.lessons.length).toBeLessThanOrEqual(7);
  expect(new Set(p.lessons.map((l) => l.id)).size).toBe(p.lessons.length);
  const left = p.lessons.slice(0, -1).filter((l) => !p.done!.includes(l.id));
  left.forEach((l, i) => { if (i) expect(l.skill).not.toBe(left[i - 1]!.skill); });
  for (const l of p.lessons) {
    expect(l.title.split(' ').length, l.title).toBeGreaterThanOrEqual(2);
    expect(l.title.split(' ').length, l.title).toBeLessThanOrEqual(5);
    expect(l.because, l.title).toMatch(/^[A-Z].*[.]$/);
    expect(l.pass).toBeTruthy();
    expect(l.tries).toBe(l.spec.sets * l.spec.repsPerSet);
    expect(l.minutes).toBeGreaterThan(0);
    expect(l.spec.title).toBe(l.title);
  }
  if (p.next) expect(p.lessons.some((l) => l.id === p.next!.lesson)).toBe(true);
}

describe('the plan', () => {
  it('starts with what Astra saw, and points at that jump', () => {
    const p = make(LOOK);
    sound(p);
    expect([p.basis, p.firstCm, p.goalLine]).toEqual(['seen', 203, 'From 2.03 m to 2.13 m']);
    expect(p.lessons[0]).toMatchObject({ skill: 'arms', title: 'Hands behind you', because: 'In your first jump your hands stop at your face.', pass: '2 of 3 jumps with both hands well behind your hips before you go', tries: 3 });
    expect(p.lessons[0]!.warmUp).toMatch(/^Stand still/);
    expect(p.lessons.at(-1)).toMatchObject({ title: 'Best jump', because: 'You started at 2.03 m. Now all of it, in one jump.', pass: 'Further than 2.03 m, your best in the first look' });
    expect(p.next).toEqual({ lesson: p.lessons[0]!.id, because: p.lessons[0]!.because, minutes: p.lessons[0]!.minutes });
    expect(p.why).not.toMatch(/nobody has seen/);
  });
  it('works with our numbers alone, and never says that somebody saw it', () => {
    const p = make(saw({ cm: 180, numbers: { armSwing: 12, takeoffAngle: 41 } }));
    sound(p);
    expect(p.basis).toBe('measured');
    expect(p.lessons[0]).toMatchObject({ skill: 'arms', because: expect.stringMatching(/^In your first jump your arms went back 12°, and this lesson asks for \d+°\.$/) });
    expect(JSON.stringify(p)).not.toMatch(/Astra/);
  });
  it('without a first look it says so, and no lesson pretends to have seen a jump', () => {
    for (const p of [make(), savedPath('jump further'), savedPath('jump higher'), savedPath('ten push-ups'), savedPath('stronger legs')]) {
      sound(p);
      expect([p.basis, p.firstCm]).toEqual(['goal', null]);
      expect(p.why).toMatch(/from your goal alone, because nobody has seen you (jump|move) yet/);
      expect(p.lessons.map((l) => l.because).join(' ')).not.toMatch(/your (first|second|third)|Astra|°/);
    }
    expect(make().goalLine).toBe('10 cm further than your first jump');
  });
  it('keeps to the rules for pain, whatever was sent', () => {
    const p = savedPath('jump further but my knee hurts', '', 'p', LOOK);
    expect([p.exercise, p.basis, p.firstCm, p.goalLine]).toEqual(['pushup', 'goal', null, 'Small, slow and easy']);
    expect(JSON.stringify(p)).not.toMatch(/your hands stop/);
  });
  it('ignores a first look at another movement, and rubbish', () => {
    expect(make({ ...LOOK, exercise: 'highjump' })).toEqual(make());
    for (const bad of [null, 'x', {}, { exercise: 'broadjump', jumps: [] }, { exercise: 'broadjump', jumps: [{}, {}, {}, {}] }]) expect(readSaw(bad)).toBeNull();
    expect(readSaw({ exercise: 'broadjump', jumps: [{ cm: 'far', numbers: { armSwing: 'x' }, note: { clear: 'yes' } }] })).toEqual({ exercise: 'broadjump', jumps: [{ cm: null, numbers: {}, note: null }] });
  });
  it('has only measured numbers and the player\'s own in the goal line', () => {
    const l = (goal: string, first: number | null, e: 'broadjump' | 'highjump' = 'broadjump') => goalLine(goal, e, first, 3);
    expect(l('add 10 cm to my broad jump', 200)).toBe('From 2.00 m to 2.10 m');
    expect(l('jump 2.5 m', 203)).toBe('From 2.03 m to 2.50 m');
    expect(l('jump 4 inches higher', 40, 'highjump')).toBe('From 40 cm to 50 cm');
    expect(l('jump further', 203)).toBe('Further than 2.03 m');
    expect(l('jump 2 m', 210)).toBe('Further than 2.10 m');
    expect(l('jump higher in 3 weeks', null, 'highjump')).toBe('Higher than your first jump');
    expect(l('jump 2.5 m', null)).toBe('To 2.50 m');
  });
});

describe('what Astra saw', () => {
  it.each([
    [HANDS, 'arms'], [UP, 'angle'], ['Your knees are still bent as your toes leave the floor, so be one long line.', 'legs'],
    ['You go up more than forward as your feet leave, so tip forward until your toes grip.', 'angle'], ['Your chest stays upright as you leave, so tip forward and push.', 'angle'],
    ['Be one long line, with your hands high and your knees straight.', null],
    ['You land on stiff legs, so let your knees soak it up.', 'landing'], ['You stop at the bottom of the dip, so bounce straight out.', 'dip'],
    ['You fall back after landing, so let your hands pull you forward.', 'landing'], ['Your knees hang low in the air, so snap them up.', null],
  ] as const)('%s', (fix, skill) => { expect(faultIn(note(fix, ''), 'broadjump')).toBe(skill); });
  it('says it to the player or not at all, and nothing about a film that was not clear', () => {
    expect(shortfall(note(UP))).toBe('you leave the ground straight up');
    expect(shortfall(note('Throw your hands further.'))).toBeNull();
    expect([faultIn({ ...note(HANDS), clear: false }, 'broadjump'), shortfall({ ...note(HANDS), clear: false })]).toEqual([null, null]);
  });
});

describe('after a lesson', () => {
  const p = make(LOOK), at = (i: number) => p.lessons[i]!, did = (lesson: string, stars: number, more: Partial<Result> = {}): Result => ({ lesson, stars, measured: true, ...more });
  it('passed goes on', () => {
    const s = next(p, did(at(0).id, 2));
    sound(s.plan);
    expect([s.lesson?.id, s.plan.done]).toEqual([at(1).id, [at(0).id]]);
    expect(s.because).toMatch(/^Passed\. /);
    expect(s.plan.next).toEqual({ lesson: at(1).id, because: s.because, minutes: at(1).minutes });
    expect(p.done).toEqual([]);
  });
  it('not passed: the same thing, a lower bar, other words, the same id', () => {
    const s = next(p, did(at(0).id, 0, { note: note(HANDS) }));
    sound(s.plan);
    expect(s.lesson).toMatchObject({ id: at(0).id, skill: 'arms', easier: 1, title: 'Brush your back pockets' });
    expect(s.lesson!.spec.rules[0]!.value).toBeLessThan(at(0).spec.rules[0]!.value);
    expect(s.lesson!.how).not.toEqual(at(0).how);
    expect(s.because).toBe('Not yet: your hands stop at your face. Now the same thing in smaller steps.');
  });
  it('after three misses something else comes first, and it comes back before the best jump', () => {
    let s = next(p, did(at(0).id, 0));
    s = next(s.plan, did(at(0).id, 0)); s = next(s.plan, did(at(0).id, 0));
    sound(s.plan);
    expect(s.lesson!.id).toBe(at(1).id);
    expect(s.plan.lessons.slice(-3).map((l) => l.id)).toContain(at(0).id);
    expect(s.because).toMatch(/^Enough of that one for now\./);
  });
  it('a new bigger fault comes next and says why, a smaller one does not', () => {
    const plain = make(saw({ cm: 200, numbers: {} })), first = plain.lessons[0]!;
    expect(first.skill).toBe('landing');
    const s = next(plain, did(first.id, 3, { note: note(HANDS) }));
    sound(s.plan);
    expect([s.lesson!.skill, s.because]).toEqual(['arms', 'Something bigger showed up: your hands stop at your face.']);
    expect(next(plain, did(first.id, 3, { note: note('You land on stiff legs, so sink.') })).lesson!.id).toBe(plain.lessons[1]!.id);
    const missed = next(plain, did(first.id, 0, { note: note(HANDS) }));
    expect([missed.lesson!.skill, missed.plan.lessons[1]!.id]).toEqual(['arms', first.id]);
  });
  it('not measured is not a miss', () => {
    const s = next(p, did(at(0).id, 0, { measured: false }));
    expect([s.lesson, s.because]).toEqual([at(0), 'That one was not measured, so it does not count. Once more.']);
  });
  it('the best jump has to beat the first look by more than it can be off', () => {
    const last = p.lessons.at(-1)!.id, ready = { ...p, done: p.lessons.slice(0, -1).map((l) => l.id) };
    expect(next(ready, did(last, 3, { cm: 206, off: 6 }))).toMatchObject({ lesson: { id: last }, because: '2.06 m is too close to your 2.03 m to call. Rest, then once more.' });
    expect(next(ready, did(last, 0, { cm: 211, off: 6 }))).toMatchObject({ lesson: null, because: 'You started at 2.03 m and jumped 2.11 m. Your goal is 2.13 m.', plan: { next: null } });
    expect(next(ready, did(last, 0, { cm: 215, off: 6 })).because).toMatch(/That is your goal\.$/);
  });
  it('always ends, whatever happens on the way', { timeout: 60_000 }, () => {
    const fixes = [HANDS, UP, 'You land on stiff legs, so sink.', 'You stop at the bottom of the dip, so bounce.', 'Nice.', ''];
    for (let seed = 1; seed <= 100; seed++) {
      let x = seed, plan = make([null, LOOK, saw({ cm: 180, numbers: { armSwing: 12, takeoffAngle: 48 } })][seed % 3]!, 'jump further', { ...RAW, player: seed % 2 ? 'athlete' : 'beginner', skills: [['landing', 'legs', 'angle'], ['arms', 'squatDeep', 'legs', 'dip', 'landing'], ['dip']][seed % 5 % 3] }), steps = 0;
      const dice = (n: number) => (x = (x * 48271) % 2147483647) % n;
      while (plan.next && steps++ < 300) {
        const s = next(plan, { lesson: plan.next.lesson, stars: dice(3), measured: dice(6) > 0, cm: 150 + dice(100), off: 5, note: dice(2) ? note(fixes[dice(fixes.length)]!) : null });
        sound(plan = s.plan);
        expect(s.because).toMatch(/\.$/);
        expect(plan.lessons.at(-1)!.title).toBe('Best jump');
        expect(s.lesson === null).toBe(plan.next === null);
      }
      expect(plan.next, `seed ${seed}`).toBeNull();
    }
  });
});

describe('the words of the lessons', () => {
  it.each(Object.keys(SKILLS) as SkillId[])('%s', (id) => {
    const w = WORDS[id], all = [...w.names, w.good, ...w.easy, w.warmUp ?? ''].join(' ');
    for (const n of w.names) { expect(n.split(' ').length).toBeGreaterThanOrEqual(2); expect(n.split(' ').length).toBeLessThanOrEqual(5); }
    expect(new Set(w.names).size).toBe(3);
    expect([2, 3]).toContain(w.easy.length);
    expect(all).not.toMatch(/\d|!|injur|\bpain|heal\b|safe|prevent/i);
  });
});
