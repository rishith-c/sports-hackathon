import { describe, expect, it } from 'vitest';
import { GameSpec } from '../src/contract';
import { BROAD_GAME, HIGH_GAME } from '../src/fixtures';
import { step } from '../src/levels';

describe('harder and easier', () => {
  for (const game of [BROAD_GAME, HIGH_GAME]) it(`${game.exercise}: moves every target the right way, a little, and says so`, () => {
    for (const harder of [true, false]) {
      const next = step(game, harder);
      expect(GameSpec.safeParse(next).success).toBe(true);
      next.rules.forEach((r, i) => {
        const was = game.rules[i], further = (r.value - was.value) * (r.is === 'atLeast' ? 1 : -1) * (harder ? 1 : -1);
        expect(further).toBeGreaterThanOrEqual(0);
        expect(Math.abs(r.value - was.value)).toBeLessThanOrEqual(was.value * 0.05 + 0.5);
      });
      expect(next.goal).toContain('instead of');
    }
  });
  it('stops at what a body can do, however often it is asked', () => {
    let hard = BROAD_GAME, easy = BROAD_GAME;
    for (let i = 0; i < 60; i++) { hard = step(hard, true); easy = step(easy, false); }
    for (const r of hard.rules) if (r.metric === 'extendAngle') expect(r.value).toBeLessThanOrEqual(172);
    for (const r of hard.rules) if (r.metric === 'armSwing') expect(r.value).toBeLessThanOrEqual(75);
    expect(hard.repsPerSet).toBe(12);
    expect(easy.repsPerSet).toBe(1);
    expect(step(easy, false).goal).toBe('Easier: nothing left to change.');
  });
});
