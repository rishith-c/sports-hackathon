import { expect, it } from 'vitest';
import type { JumpClip } from '../src/contract';
import { BROAD_GAME, FAKE_JUMPS, FAKE_REPS, PUSHUP_GAME } from '../src/fixtures';
import { coachWords, oneFix, pushupReview, resultAdvice } from '../src/ui/result';

it('uses measured depth and tempo when the remote coach cannot answer', () => {
  const reps = Array.from({ length: 10 }, (_, i) => ({ ...FAKE_REPS[0], downMs: i === 9 ? 810 : 950 }));
  const advice = resultAdvice(PUSHUP_GAME, reps, oneFix(PUSHUP_GAME, reps));
  expect(advice?.good).toMatch(/Depth.*10 of 10/);
  expect(advice?.cue).toContain('one full second');
  expect(advice?.seen).toMatch(/rep 10.*0.81 s.*0.9 s/);
  expect(coachWords(advice, '', { k: 'no', text: 'Astra is not there right now.' })).toEqual([advice?.cue, advice?.seen]);
});

it('coaches the last jump even if the first was farther, but never a discarded clip', () => {
  const first = { ...FAKE_JUMPS[0], distanceCm: 233 };
  const rep = { ...FAKE_JUMPS[1], distanceCm: 198, landAngle: 150 };
  const clip: JumpClip = { exercise: 'broadjump', rep, takeoff: 123, land: 567, top: 345, distanceErrorCm: 8, heightError: 3, frames: [], video: null };
  for (const reps of [[rep], [first, rep]]) {
    const advice = resultAdvice(BROAD_GAME, reps, null, clip);
    expect(advice?.seen).toMatch(/Last jump.*198 cm ± 8 cm.*150°/);
    expect(advice?.cue).toContain('knees');
  }
  expect(resultAdvice(BROAD_GAME, [first], null, clip)).toBeNull();
});

it('shows what each push-up achieved or missed without awarding unseen angles', () => {
  expect(pushupReview(PUSHUP_GAME, FAKE_REPS[0])[1]).toContain('Depth');
  expect(pushupReview(PUSHUP_GAME, FAKE_REPS[1])).toEqual(['Try again', 'Go lower']);
  expect(pushupReview(PUSHUP_GAME, FAKE_REPS[3])).toEqual(['Clean', 'Next time · Slower on the way down']);
  const front = { ...FAKE_REPS[0], lowAngle: null, lineOff: null, downMs: null };
  expect(pushupReview(PUSHUP_GAME, front)[0]).toBe('Not seen');
  expect(pushupReview(PUSHUP_GAME, { ...front, flaw: 'Half way down' })[1]).toContain('Lower your chest');
});

it('keeps the correct Astra verdict with the original rep, falling back to local measurements when uncertain', () => {
  const r = FAKE_REPS[1];
  const verdict = { n: r.n, real: true, clean: false, reason: 'Left shoulder dropped' };
  expect(pushupReview(PUSHUP_GAME, r, { verdict: () => verdict })).toEqual(['Try again', 'Astra · Left shoulder dropped']);
  expect(pushupReview(PUSHUP_GAME, r, { verdict: () => ({ ...verdict, clean: null, reason: '' }) })).toEqual(['Try again', 'Go lower']);
  expect(pushupReview(PUSHUP_GAME, FAKE_REPS[0], { verdict: () => verdict })[0]).toBe('Clean');
});
