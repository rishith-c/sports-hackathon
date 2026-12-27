import { beforeEach, expect, it, vi } from 'vitest';
import { chooseWithCodex } from '../server/goal/codex';
import { buildPath } from '../server/goal/path';

const ask = vi.hoisted(() => vi.fn());
vi.mock('../server/talk/codex', () => ({ Codex: { open: async () => ({ dead: false, ask, stop() {} }) } }));

const SAID = {
  player: 'beginner', exercise: 'pushup', skills: ['pushLine', 'pushDeep', 'pushHead'], testReps: 1, title: 'First pull-up', reps: 3, restSeconds: 60, evidence: [],
  moves: [{ move: 'bicepscurl', reps: 6, name: 'Strengthen your pull' }, { move: 'plank', reps: 20, name: 'Keep body steady' }, { move: 'glutebridge', reps: 6, name: 'Build hip stability' }],
};
beforeEach(() => { ask.mockReset(); ask.mockResolvedValue(JSON.stringify(SAID)); });
const told = () => JSON.parse(ask.mock.calls[0]![0]) as { goal: string; without: string[]; hint?: string };

it('makes a whole routine from the other movements Astra chose', async () => {
  const goal = 'my first pull-up', path = buildPath((await chooseWithCodex(goal))!, goal, 'p', true, 'codex')!.path;
  expect(path.lessons[0]!.move).toBe('deadhang');
  expect(path.lessons.at(-1)!.move).toBe('pullup');
  expect(path.lessons.map((l) => l.move)).toEqual(expect.arrayContaining(['bicepscurl', 'plank', 'glutebridge']));
  expect(path.lessons.find((l) => l.move === 'bicepscurl')!.title).toBe('Strengthen your pull');
});
it('tells Astra which movement the goal already names, and what the player has no bar for', async () => {
  await chooseWithCodex('get better at planks');
  expect(told().hint).toContain('plank');
  expect(told().without).toEqual(expect.arrayContaining(['plank', 'pullup']));
});
it('keeps a path for somebody in pain gentle, whatever Astra chose', async () => {
  const goal = 'my knee hurts but i want to get fit', raw = (await chooseWithCodex(goal))!;
  expect(told().hint).toContain('gentle');
  expect(buildPath(raw, goal, 'p', true, 'codex')!.path.lessons.some((l) => l.move)).toBe(false);
});
it('does not take a movement that is not on the list', async () => {
  ask.mockResolvedValue(JSON.stringify({ ...SAID, moves: [{ move: 'backflip', reps: 5, name: 'Flip' }] }));
  expect(await chooseWithCodex('get fit')).toBeNull();
});
