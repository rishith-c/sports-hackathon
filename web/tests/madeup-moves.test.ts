import { expect, it } from 'vitest';
import { Session } from '../src/app';
import { DEMOS } from '../src/arena/demos';
import { MadeUp } from '../src/madeup';
import { MOVES } from '../src/moves';

/** Every exercise that can be typed as a goal. In practice the made-up player must do it to the end, or the player waits for ever. */
it.each(Object.entries(MOVES).filter(([id]) => DEMOS[id]).map(([id, m]) => [id, m.name]))('practice plays %s to the end', async (_id, name) => {
  const session = new Session({ save: () => true }), player = new MadeUp((f) => session.frame(f));
  await session.goal(name);
  session.start();
  const from = 100_000; let now = from;
  for (; now < from + 240_000 && session.state.phase !== 'result'; now += 33) { player.step(now, session.state, false); session.tick(now); }
  const s = session.state;
  expect([s.phase, s.message]).toEqual(['result', s.message]);
  if (s.phase === 'result') expect(s.earned.measured).toBe(true);
});
/** A goal about a shot opens the form coach, so practice never has to play it. */
it('has an example of everything but the basketball shot', () => expect(Object.keys(MOVES).filter((id) => !DEMOS[id])).toEqual(['shot']));
