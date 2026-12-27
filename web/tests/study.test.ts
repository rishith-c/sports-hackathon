import { describe, expect, it } from 'vitest';
import { checkStudy, question, readStudy, schema } from '../server/study';
import { equal, furthest, type Found } from '../src/study';

const jumps = (...l: [number | null, number][]) => l.map(([length, off]) => ({ length, off }) as Found);
const marks = { arms: 2, dip: 3, takeoff: 3, air: 4, landing: 3 }, answer = (more = {}) => ({ jumps: [{ seen: 'a', ...marks }, { seen: 'b', ...marks }], best: 2, why: 'You drive forward with your whole body.', part: 'arms', change: 'Swing both arms further behind your hips.', drill: 'Swing your arms and rise onto your toes.', cue: 'Arms back, then drive', ...more });

describe('film study', () => {
  it('calls jumps equal when their errors overlap', () => {
    const all = jumps([1.41, 0.13], [2.12, 0.18], [1.6, 0.21], [2.15, 0.17]);
    expect(furthest(all)).toEqual([1, 3]);
    expect(equal(all[1], all[2])).toBe(false);
    expect(furthest(jumps([null, 0], [null, 0]))).toEqual([]);
    expect(furthest(jumps([null, 0], [1.2, 0.1]))).toEqual([1]);
  });
  it('takes a good answer and counts the best jump from 0', () => { expect(checkStudy(answer(), 2)).toMatchObject({ best: 1, part: 'arms', marks: [marks, marks] }); });
  it.each([['a number in the words', { why: 'You flew 2 metres.' }], ['a number as a word', { change: 'Swing for ten seconds.' }], ['health', { change: 'Bend more so nothing can hurt.' }], ['a best jump that is not there', { best: 3 }], ['a mark out of range', { jumps: [{ ...marks, arms: 5 }, marks] }],
    ['too few jumps', { jumps: [marks] }], ['an unknown part', { part: 'hair' }], ['no words', { cue: '' }]])('refuses %s', (_, more) => { expect(() => checkStudy(answer(more), 2)).toThrow(); });
  it('refuses a question that is not one', () => {
    for (const bad of [null, {}, { jumps: [] }, { jumps: Array(7).fill({}) }, { jumps: [{ sheets: [] }] }, { jumps: [{ sheets: [{ jpeg: '<', pictures: [{ t: 1 }] }] }] }]) expect(() => readStudy(bad)).toThrow('bad-request');
  });
  it('asks for exactly as many jumps as there are', () => {
    expect(schema(3).properties.jumps).toMatchObject({ minItems: 3, maxItems: 3 });
    expect(question([{ times: { bottom: 950, takeoff: 1183 }, sheets: [{ jpeg: Buffer.alloc(0), pictures: [{ t: 0 }, { t: 100 }] }] }])).toContain('leaving the ground at 1.18 s');
  });
});
