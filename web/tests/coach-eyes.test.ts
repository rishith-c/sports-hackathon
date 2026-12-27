import { expect, it } from 'vitest';
import { LiveCoach } from '../src/coach-live';
import type { JumpClip, Rule } from '../src/contract';

/** While Astra watches, the coach says the number and that he is looking. Our own advice comes only when Astra's does not. */
const rules = [{ metric: 'armSwing', is: 'atLeast', value: 60, cue: 'Swing your arms further back' }] as unknown as Rule[];
const jump = (distanceCm: number, armSwing: number) => ({ exercise: 'broadjump', rep: { distanceCm, armSwing }, distanceErrorCm: 4 }) as unknown as JumpClip;
const coachOf = (eyes: boolean) => {
  const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); return 0; });
  coach.begin({ exercise: 'broadjump', rules });
  coach.eyes = eyes;
  return { said, coach };
};
it('says the number and that he is looking, and no advice of his own', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 20));
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/^180\..*Got it\. Walk back, I'm looking at it$/);
  expect(said[0]).not.toMatch(/arm/i);
});
it('gives his own advice once when Astra\'s does not come', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 20)); coach.tick(20_000);
  coach.own(); coach.own();
  expect(said).toHaveLength(2);
  expect(said[1]).toMatch(/arm/i);
});
it('talks as before when Astra does not watch', () => {
  const { said, coach } = coachOf(false);
  coach.jump(jump(180, 20)); coach.own();
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/arm/i);
});
