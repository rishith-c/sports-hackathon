import { describe, expect, it } from 'vitest';
import { repFeedback } from '../src/app/rep-feedback';
import type { Rep } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { lessonById } from '../src/learn';
import { MOVES } from '../src/moves';

const depth = lessonById('pushup-depth')!.spec;
const clean = { ...FAKE_REPS[0], flaw: null };
const short = { ...clean, lowAngle: 143, flaw: 'Half way down' };
const front = (flaw: Rep['flaw'], depth: number | null) => ({
  ...clean, lowAngle: null, lineOff: null, flaw, front: { depth, left: 0.91, right: 0.45, flare: null, sag: null },
});

describe('instant push-up feedback', () => {
  it('skips empty sets, other exercises and planks temporarily filed under push-up', () => {
    const plank = { ...PUSHUP_GAME, move: MOVES.plank };
    expect(repFeedback(depth, [])).toBeNull();
    expect(repFeedback(SQUAT_GAME, [short])).toBeNull();
    expect(repFeedback(plank, [short])).toBeNull();
  });

  it('counts shallow reps, explains the limit, suggests an easier version after two, then praises a correction', () => {
    expect(repFeedback(depth, [short])).toMatchObject({ clean: 0, total: 1, good: false, why: expect.stringMatching(/143°.*105°/), easier: null });
    expect(repFeedback(depth, [short, short])?.easier).toContain('knees');
    expect(repFeedback(depth, [short, short, clean])).toMatchObject({ clean: 1, total: 3, good: true, cue: expect.stringContaining('Better'), why: expect.stringMatching(/143°.*88°/), easier: null });
  });

  it('uses front depth as a fraction, preserves hidden values and compares arms', () => {
    const half = front('Half way down', 0.49);
    expect(repFeedback(depth, [half])?.why).toContain('49%');
    expect(repFeedback(depth, [half, front(null, 0.87)])?.cue).toContain('Better depth');
    expect(repFeedback(depth, [front(undefined, null)])).toMatchObject({ good: null, clean: 0, total: 1 });
    expect(repFeedback(depth, [front('Left arm did the work', 0.78)])).toMatchObject({ cue: expect.stringContaining('evenly'), why: expect.stringMatching(/91%.*45%/) });
    expect(repFeedback(depth, [front('Arms not straight at the top', 0.9)])?.cue).toContain('straight');
  });

  it('gives one hip cue without making up a direction, and uses seconds for tempo', () => {
    const line = repFeedback(PUSHUP_GAME, [{ ...clean, lineOff: 38 }])!;
    expect(line.cue).toContain('together');
    expect(line.why).toContain('38°');
    const fast = { ...clean, downMs: 480 };
    expect(repFeedback(lessonById('pushup-slow')!.spec, [fast])?.why).toContain('0.48 s');
    expect(repFeedback(PUSHUP_GAME, [fast])?.good).toBe(true);
  });
});
