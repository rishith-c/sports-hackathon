import { describe, expect, it } from 'vitest';
import { LOOKS, Pace } from '../src/cloud/pace';

/** A computer that draws this many pictures a second with each look. */
const run = (p: Pace, seconds: number, fps: (level: number) => number) => { let changes = 0; for (let i = 0; i < seconds; i++) if (p.second(fps(p.level))) changes++; return changes; };
describe('Pace', () => {
  it('leaves a fast computer alone', () => { const p = new Pace(); expect(run(p, 300, () => 60)).toBe(0); expect(p.level).toBe(0); });
  it('finds the richest look that is smooth within six seconds', () => {
    const p = new Pace(); run(p, 6, (l) => [28, 36, 44, 58, 60][l]); expect(p.level).toBeGreaterThanOrEqual(3);
    const q = new Pace(); run(q, 6, (l) => [44, 57, 60, 60, 60][l]); expect(q.level).toBe(1);
  });
  it('does not go up and down all the time', () => { const p = new Pace(); expect(run(p, 120, (l) => [44, 58, 60, 60, 60][l])).toBeLessThanOrEqual(9); });
  it('keeps the good look when nothing makes it faster', () => {
    const p = new Pace(); run(p, 12, () => 30); expect(p.level).toBe(0);
    expect(run(p, 40, () => 30)).toBe(0);
  });
  it('stays with the lightest look on a computer that is too slow for all of them', () => { const p = new Pace(); run(p, 120, () => 18); expect(p.level).toBe(LOOKS.length - 1); });
  it('one bad second is not a slow computer', () => { const p = new Pace(); for (const f of [60, 45, 60, 60, 47, 60]) p.second(f); expect(p.level).toBe(0); });
  it('starts where it was, and never outside the list', () => { expect(new Pace(3).level).toBe(3); expect(new Pace(99).level).toBe(LOOKS.length - 1); expect(new Pace(NaN).level).toBe(0); });
});
