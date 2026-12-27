import { describe, expect, it } from 'vitest';
import { GameSpec } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';

describe('contract', () => {
  it('accepts the hand-written games', () => {
    for (const g of [PUSHUP_GAME, SQUAT_GAME]) expect(GameSpec.parse(g)).toEqual(g);
  });

  it('turns down a movement the app cannot measure', () => {
    expect(GameSpec.safeParse({ ...PUSHUP_GAME, exercise: 'swimming' }).success).toBe(false);
  });

  it('gives every push-up rule one made-up rep that breaks it', () => {
    for (const r of PUSHUP_GAME.rules) {
      const broken = FAKE_REPS.filter((x) => { const v = x[r.metric]; return v !== null && (r.is === 'atMost' ? v > r.value : v < r.value); });
      expect(broken).toHaveLength(1);
    }
  });
});
