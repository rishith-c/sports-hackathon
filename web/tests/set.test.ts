import { expect, it } from 'vitest';
import { checkSet, promptSet, readReps, type SetJob } from '../server/set';
import type { SheetIn } from '../server/look';

const NOTE = { clear: true, seen: '', good: 'Your back stayed long.', fix: 'Your hips hung down at the bottom, so squeeze your seat.', why: 'Then your chest does the work.', cue: 'Seat tight', drill: 'Hold the top position.', say: 'You kept a steady rhythm. Now squeeze your seat on the way down.' };
const sheets = (n: number): SheetIn[] => [{ jpeg: Buffer.alloc(0), pictures: Array.from({ length: n }, (_, i) => ({ t: i * 500 })) }];
const reps = [1, 2, 3].map((n) => ({ n, numbers: {} }));

it('reads which repetitions are on the sheets, two pictures each', () => {
  expect(readReps([{ n: 4, numbers: { lowAngle: 88.4, lineOff: null, heightCm: 3 } }, { n: 6 }], sheets(4))).toEqual([{ n: 4, numbers: { lowAngle: 88.4 } }, { n: 6, numbers: {} }]);
  for (const [raw, n] of [[[], 0], [null, 2], [[{ n: 1 }], 3], [[{ n: 2 }, { n: 1 }], 4], [[{ n: 1.5 }], 2], [[{ n: '1' }], 2], [Array.from({ length: 13 }, (_, i) => ({ n: i + 1 })), 26]] as const) expect(() => readReps(raw, sheets(n))).toThrow('bad-request');
});

it('gives one verdict for each repetition we sent, and none for one that Astra left out or could not tell', () => {
  const note = checkSet({ ...NOTE, reps: [{ number: 1, done: 'real', is: 'clean', reason: 'ignored' }, { number: 3, done: 'cannot tell', is: 'cannot tell', reason: '' }, { number: 9, done: 'real', is: 'clean', reason: '' }] }, reps);
  expect(note.reps).toEqual([{ n: 1, real: true, clean: true, reason: '' }, { n: 2, real: null, clean: null, reason: '' }, { n: 3, real: null, clean: null, reason: '' }]);
  expect(note).toMatchObject({ clear: true, fix: NOTE.fix, say: NOTE.say });
});

it('never calls one clean that was none, and a bad reason costs only the reason', () => {
  const said = [{ number: 1, done: 'not real', is: 'clean', reason: 'You were sitting.' }, { number: 2, done: 'real', is: 'not clean', reason: 'hips hang down' }, { number: 3, done: 'real', is: 'not clean', reason: 'this can hurt your back' }];
  expect(checkSet({ ...NOTE, reps: said }, reps).reps).toEqual([{ n: 1, real: false, clean: null, reason: 'You were sitting' }, { n: 2, real: true, clean: false, reason: 'hips hang down' }, { n: 3, real: true, clean: false, reason: '' }]);
  // Pictures that show nothing take nothing away.
  expect(checkSet({ ...NOTE, clear: false, reps: said }, reps).reps!.every((r) => r.real === null && r.clean === null)).toBe(true);
  expect(() => checkSet({ ...NOTE, fix: 'Do 10 more.', reps: said }, reps)).toThrow();
});

it('tells Astra which numbers can be wrong and lets the pictures decide', () => {
  const text = promptSet({ exercise: 'pushup', goal: 'more push-ups', teaches: '', times: {}, reps: [{ n: 7, numbers: { lowAngle: 91.7 } }], numbers: {} } as SetJob, sheets(2));
  expect(text).toContain('The repetitions: 7.');
  expect(text).toMatch(/7: .* 92/);
  expect(text).toContain('The pictures decide');
});
