import { describe, expect, it } from 'vitest';
import type { JumpClip } from '../src/contract';
import { climb, loadCourse, newCourse, saveCourse, wanted, withJump, type Course } from '../src/course';
import { savedPath } from '../src/goal';

const now = new Date(2026, 11, 27, 14);
const jump = (exercise: 'broadjump' | 'highjump', cm: number | null) => ({ exercise, heightError: 8, distanceErrorCm: 9.6, rep: { distanceCm: exercise === 'broadjump' ? cm : null, heightCm: exercise === 'highjump' ? cm : 30 } }) as unknown as JumpClip;
const jumps = (goal: string | null, exercise: 'broadjump' | 'highjump', ...cm: (number | null)[]): Course => cm.reduce<Course>((c, x) => withJump(c, jump(exercise, x), now), { ...newCourse(), path: goal === null ? null : savedPath(goal) });

describe('the number in a goal', () => {
  it.each([
    ['Add 10 cm to my broad jump', 180, 190], ['jump 2 m', 180, 200], ['broad jump 2.3 meters', 180, 230], ['jump further than 2 m', 180, 200], ['get to 210 cm', 180, 210],
    ['5 inches higher', 40, 53], ['jump 1 foot further', 180, 210], ['improve my jump by 15 cm', 180, 195], ['+8cm', 180, 188],
  ])('%s, from %i, is %i', (goal, from, to) => expect(wanted(goal, from)).toBe(to));
  it.each([['jump further', 180], ['20 push-ups', 180], ['jump 9 m', 180], ['I am 175 cm tall and want to jump', 40]])('%s names none', (goal, from) => expect(wanted(goal, from)).toBeNull());
});

describe('how far the player has come', () => {
  it('is nothing before the first measured jump', () => {
    expect(climb(newCourse(), 'broadjump')).toBeNull();
    expect(climb(jumps(null, 'broadjump', null), 'broadjump')).toBeNull();
  });
  it('goes from the first jump to the number in the goal', () => {
    expect(climb(jumps('Add 10 cm to my broad jump', 'broadjump', 180, 176, 185), 'broadjump')).toMatchObject({ first: 180, best: 185, to: 190, part: 0.5, reached: false, own: true, count: 3 });
    expect(climb(jumps('Add 10 cm to my broad jump', 'broadjump', 180, 191), 'broadjump')).toMatchObject({ part: 1, reached: true });
  });
  it('goes to the next round mark when the goal names no number, also for the other kind of jump', () => {
    expect(climb(jumps('jump further', 'broadjump', 183), 'broadjump')).toMatchObject({ to: 190, part: 0.3, own: false, reached: false });
    expect(climb(jumps('Add 10 cm to my broad jump', 'highjump', 41), 'highjump')).toMatchObject({ to: 45, own: false });
  });
});

describe('keeping it', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it('comes back the same, path and all', () => {
    const s = store(), c = jumps('jump further', 'broadjump', 183, 188);
    expect(saveCourse(c, s)).toBe(true);
    expect(loadCourse(s)).toEqual(c);
    expect(c.marks[1]).toEqual({ day: '2026-12-27', exercise: 'broadjump', cm: 188, error: 9.6 });
  });
  it('starts fresh from broken text, and keeps the jumps when only the path is broken', () => {
    const s = store(); s.setItem('somatic.course', '{oops');
    expect(loadCourse(s)).toEqual(newCourse());
    s.setItem('somatic.course', JSON.stringify({ ...jumps(null, 'broadjump', 183), path: { id: 'x' } }));
    expect(loadCourse(s)).toMatchObject({ path: null, marks: [{ cm: 183 }] });
  });
  it('keeps a path from when the foot was still called ankle', () => {
    const path = savedPath('land softer'), old = JSON.stringify({ ...newCourse(), path: { ...path, lessons: path.lessons.map((l) => ({ ...l, place: 'foot' })) } }).replaceAll('"foot"', '"ankle"');
    expect(old).toContain('"place":"ankle"');
    expect(loadCourse({ getItem: () => old }).path?.lessons.map((l) => l.place)).toEqual(path.lessons.map(() => 'foot'));
  });
  it('stays small, and never forgets the first jump', () => {
    const c = jumps(null, 'broadjump', 150, ...Array.from({ length: 400 }, () => 170));
    expect(c.marks).toHaveLength(301);
    expect(climb(c, 'broadjump')!.first).toBe(150);
  });
});
