import { describe, expect, it } from 'vitest';
import { newCourse, type Course, type Mark } from '../src/course';
import { savedPath } from '../src/goal';
import { newProgress, type Progress } from '../src/learn';
import { chart, dayName, jumpWords, weakest, weekDays } from '../src/ui/progress';

const now = new Date(2026, 11, 27, 14); // a Sunday
const mark = (cm: number, error: number | null = 9, day = '2026-12-27', exercise: Mark['exercise'] = 'broadjump'): Mark => ({ cm, error, day, exercise });
const course = (goal: string | null, ...marks: Mark[]): Course => ({ ...newCourse(), path: goal ? savedPath(goal) : null, marks });
const GOAL = 'Add 25 cm to my broad jump', path = savedPath('jump further');
const starred = (...stars: number[]): Progress => ({ ...newProgress(), lessons: Object.fromEntries(stars.map((n, i) => [path.lessons[i].id, { stars: n, best: 1, xp: 1, times: 1, lastDay: '2026-12-27' }])) });

describe('the words', () => {
  it('say what to do before the first jump, and claim nothing', () => {
    const w = jumpWords(newCourse(), 'highjump');
    expect(w).toMatchObject({ better: false, best: null, goal: '', left: '' });
    expect(w.title).toContain('high jump'); expect(w.text).toContain('Jump once');
  });
  it('count what is left to the goal', () => {
    const w = jumpWords(course(GOAL, mark(180), mark(198)), 'broadjump');
    expect(w).toMatchObject({ title: 'You jump 18 cm further', left: '7 cm to go', goal: 'Your goal, 205 cm', better: true });
    expect(jumpWords(course(GOAL, mark(180), mark(205)), 'broadjump')).toMatchObject({ left: 'Goal reached', reached: true });
    expect(jumpWords(course(null, mark(183)), 'broadjump')).toMatchObject({ left: '7 cm to go', goal: 'Next mark, 190 cm', title: 'You start at 183 cm' });
  });
  it('say better only when the gain is larger than the error of both jumps', () => {
    // Two jumps that can each be 9 cm off can differ by 13 cm, with no change in the player.
    expect(jumpWords(course(null, mark(180), mark(193)), 'broadjump')).toMatchObject({ better: false, title: 'Your best is 193 cm' });
    expect(jumpWords(course(null, mark(180), mark(193)), 'broadjump').text).toContain('too close to call');
    expect(jumpWords(course(null, mark(180), mark(194)), 'broadjump')).toMatchObject({ better: true, title: 'You jump 14 cm further' });
    expect(jumpWords(course(null, mark(40, 2, '2026-12-27', 'highjump'), mark(44, 2, '2026-12-27', 'highjump')), 'highjump').title).toBe('You jump 4 cm higher');
  });
  it('never take an unknown error for zero', () => {
    const w = jumpWords(course(null, mark(180, null), mark(230, null)), 'broadjump');
    expect(w.better).toBe(false); expect(w.text).toContain('not measured');
  });
  it('do not praise equal jumps, and keep the kinds apart', () => {
    expect(jumpWords(course(null, mark(180), mark(180), mark(180)), 'broadjump')).toMatchObject({ better: false, title: 'Your best is 180 cm' });
    expect(jumpWords(course(null, mark(180), mark(40, 2, '2026-12-27', 'highjump')), 'highjump').marks).toHaveLength(1);
  });
  it('name the day where the player is', () => {
    expect([dayName('2026-12-27', now), dayName('2026-12-26', now), dayName('2026-12-01', now)]).toEqual(['Today', 'Yesterday', 'Dec 1']);
  });
});

describe('the drawing', () => {
  const many = Array.from({ length: 300 }, (_, i) => mark(170 + (i % 40), 10, `2026-12-${String(1 + Math.floor(i / 12)).padStart(2, '0')}`));
  const cases: [string, Mark[], number][] = [
    ['one jump', [mark(180)], 190], ['two jumps', [mark(180), mark(188)], 205], ['equal jumps', [mark(180), mark(180), mark(180)], 190], ['equal jumps with no error known', [mark(180, null), mark(180, null)], 181],
    ['a best far past the goal', [mark(150), mark(260)], 175], ['the goal met exactly', [mark(180), mark(190)], 190], ['a low high jump', [mark(4, 9)], 5], ['300 jumps', many, 220],
  ];
  it.each(cases.flatMap(([name, marks, to]) => [[1220, 380], [1030, 200], [1700, 560]].map(([w, h]) => [name, w, h, marks, to] as const)))('%s stays inside %i by %i', (_, w, h, marks, to) => {
    const c = chart(marks, to, w, h, now), ys = [...c.dots.flatMap((d) => [d.y, d.up ?? d.y, d.down ?? d.y]), c.bestY, c.goalY, ...c.ticks.map((t) => t.y)], xs = [...c.dots.map((d) => d.x), ...c.days.map((d) => d.x)];
    expect(c.dots).toHaveLength(marks.length);
    for (const y of ys) { expect(y).toBeGreaterThanOrEqual(c.top); expect(y).toBeLessThanOrEqual(c.bottom); }
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(c.left); expect(x).toBeLessThanOrEqual(c.right); }
    expect(c.line).not.toMatch(/NaN|Infinity/);
    expect(c.ticks.length).toBeGreaterThan(1); expect(c.ticks.length).toBeLessThan(8);
    // Room for the words above the upper line and below the lower one.
    expect(Math.min(c.bestY, c.goalY) - c.top).toBeGreaterThan(Math.min(74, h * 0.2) - 2); expect(c.bottom - Math.max(c.bestY, c.goalY)).toBeGreaterThan(32);
    expect(c.dots.filter((d) => d.is === 'best')).toHaveLength(1);
  });
  it.each([220, 233, 234, 260])('keeps goal %i and a 233 cm best in their own column on a short screen', (goal) => {
    const c = chart([mark(229), mark(233)], goal, 880, 158, now);
    expect(c.line.endsWith(`H${c.right}`)).toBe(true);
    expect(c.labels.x).toBeGreaterThan(c.right + 12);
    expect(c.labels.left).toBeGreaterThanOrEqual(32);
    expect(c.labels.note).toBeLessThanOrEqual(150);
    expect(c.labels.best).toBeGreaterThan(18);
    expect(c.labels.best).toBeLessThanOrEqual(150);
    if (goal >= 233) expect(c.labels.best - c.labels.note).toBeGreaterThan(24);
    else expect(c.labels.left - c.labels.best).toBeGreaterThan(38);
  });
  it('steps up only with a new best, and higher is up', () => {
    const c = chart([mark(180), mark(176), mark(190), mark(190), mark(185)], 205, 1200, 400, now);
    expect(c.dots.map((d) => d.is)).toEqual(['step', '', 'best', '', '']);
    expect(c.line.match(/V/g)).toHaveLength(1);
    expect(c.dots[1].y).toBeGreaterThan(c.dots[0].y); expect(c.goalY).toBeLessThan(c.bestY);
  });
  it('gives equal centimetres equal height, and shows the error at that scale', () => {
    const c = chart([mark(180, 10), mark(190, null)], 200, 1200, 400, now), [a, b] = c.dots;
    expect(a.y - b.y).toBeCloseTo(b.y - c.goalY); expect(a.y - a.up!).toBeCloseTo(a.y - b.y); expect(b.up).toBeNull();
  });
  it('names today and leaves out days that would touch', () => {
    const { days } = chart(many, 220, 1000, 300, now);
    days.slice(1).forEach((d, i) => expect(d.x - days[i].x).toBeGreaterThan(77));
    expect(chart([mark(180, 9, '2026-12-20'), mark(181)], 190, 1000, 300, now).days.map((d) => d.text)).toEqual(['Dec 20', 'Today']);
  });
});

describe('under the drawing', () => {
  it('fills the week from the streak and the jumps, Monday first', () => {
    const progress = { ...newProgress(), streak: 2, lastDay: '2026-12-26' };
    expect(weekDays({ course: course(null, mark(180, 9, '2026-12-22')), progress, now }).map((d) => d.is)).toEqual(['missed', 'done', 'missed', 'missed', 'done', 'done', 'today']);
    expect(weekDays({ course: newCourse(), progress: newProgress(), now: new Date(2026, 11, 23) }).map((d) => d.is)).toEqual(['missed', 'missed', 'today', 'ahead', 'ahead', 'ahead', 'ahead']);
  });
  it('picks the tried skill with the fewest stars, never a locked one', () => {
    expect(weakest(starred(3, 1), path.lessons)).toMatchObject({ lesson: { id: path.lessons[1].id }, stars: 1 });
    expect(weakest(newProgress(), path.lessons)).toMatchObject({ lesson: { id: path.lessons[0].id }, stars: 0 });
    expect(weakest(starred(3, 3), path.lessons)).toMatchObject({ lesson: { id: path.lessons[2].id }, stars: 0 });
    expect(weakest(starred(...path.lessons.map(() => 3)), path.lessons)).toBeNull();
  });
});
