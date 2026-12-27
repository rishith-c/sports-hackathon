import { expect, it } from 'vitest';
import { LiveCoach } from '../src/coach-live';
import type { JumpClip, Rule } from '../src/contract';

/** While Astra watches, the coach says the number and that he is looking. Our own advice comes only when Astra's does not. */
const rules = [{ metric: 'lowAngle', is: 'atMost', value: 95, cue: 'Bend your knees more' }] as unknown as Rule[];
const jump = (distanceCm: number, lowAngle: number) => ({ exercise: 'broadjump', rep: { distanceCm, lowAngle }, distanceErrorCm: 4 }) as unknown as JumpClip;
const coachOf = (eyes: boolean) => {
  const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); return 0; });
  coach.begin({ exercise: 'broadjump', rules });
  coach.eyes = eyes;
  return { said, coach };
};
it('says the number and that he is looking, and no advice of his own', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 125));
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/^180\..*Got it\. Walk back, I'm looking at it$/);
  expect(said[0]).not.toMatch(/bend|lower|deep|sit|knee/i);
});
it('gives his own advice once when Astra\'s does not come', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 125)); coach.tick(20_000);
  coach.own(); coach.own();
  expect(said).toHaveLength(2);
  expect(said[1]).toMatch(/bend|lower|deep|sit|knee/i);
});
it('talks as before when Astra does not watch', () => {
  const { said, coach } = coachOf(false);
  coach.jump(jump(180, 125)); coach.own();
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/bend|lower|deep|sit|knee/i);
});
it('keeps a miss to himself that is smaller than the camera can be sure of', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 100)); coach.tick(20_000); coach.own();
  expect(said).toHaveLength(1);
});

it('keeps the measured correction when the relay fails during the spoken distance', () => {
  const { said, coach } = coachOf(true);
  coach.jump(jump(180, 125));
  coach.own();
  expect(said).toHaveLength(1);
  coach.tick(1000);
  coach.tick(1200);
  expect(said).toHaveLength(2);
  expect(said[1]).toMatch(/bend|lower|deep|sit|knee/i);
});
