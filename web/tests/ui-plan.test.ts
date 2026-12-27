import { expect, it, vi } from 'vitest';
import { dayPlan, samplePlayer } from '../src/learn/days';
vi.mock('../src/ui/tokens.css', () => ({})); vi.mock('../src/ui/plan.css', () => ({})); vi.mock('../src/ui/motion.css', () => ({}));
import { besideDay, daysOnTrack, metres, startWords } from '../src/ui/plan';
import type { PlanWorld } from '../src/ui/plan-world';

const now = new Date('2026-12-27T14:00:00'), s = samplePlayer(now), plan = dayPlan(s.path, s.progress, now, s.marks);
const track = (p: typeof plan) => { const set = vi.fn(); daysOnTrack(p, { set } as unknown as PlanWorld); return { days: set.mock.calls[0][0] as { n: number; done: boolean }[], at: set.mock.calls[0][1] as number }; };

it('he stands at today, and only the days before it are done', () => {
  const { days, at } = track(plan);
  expect(at).toBe(6); expect(days).toHaveLength(14);
  expect(days.filter((d) => d.done).every((d) => d.n < 6)).toBe(true);
});
it('with today finished he stands at tomorrow, and after the last day at the goal', () => {
  const finished = { ...plan, today: { ...plan.today, step: null, finished: true } };
  expect(track(finished).at).toBe(7); expect(track(finished).days[5].done).toBe(true);
  const nobody = { ...plan, today: { ...plan.today, day: null, step: null } };
  expect(track({ ...nobody, days: plan.days.map((d) => ({ ...d, state: 'done' as const })) }).at).toBe(15);
  // A plan that starts tomorrow is not over.
  expect(track(nobody).at).toBe(1);
});
it('the button starts the day, goes on with it, and is gone when nothing is left', () => {
  const day = plan.today.day!, begun = { ...day, steps: day.steps.map((x, i) => ({ ...x, done: i === 0 })) };
  expect(startWords({ ...plan, today: { ...plan.today, day: { ...day, steps: day.steps.map((x) => ({ ...x, done: false })) } } })).toBe('Start day 6');
  expect(startWords({ ...plan, today: { ...plan.today, day: begun } })).toBe('Continue day 6');
  expect(startWords({ ...plan, today: { ...plan.today, step: null } })).toBeNull();
});
it('beside a day stands its best number only when one was measured', () => {
  expect(besideDay(plan, plan.days[5])).toBe('Today');
  expect(besideDay(plan, plan.days[8])).toBe('');
  expect(besideDay(plan, { ...plan.days[0], state: 'done', cm: 203 })).toBe('2.03 m'); expect(besideDay(plan, { ...plan.days[0], state: 'done', cm: null })).toBe('');
  expect(metres(98)).toBe('0.98 m');
});
