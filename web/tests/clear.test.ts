import { expect, it } from 'vitest';
import type { Rep } from '../src/contract';
import { LESSONS } from '../src/learn/lessons';
import { judge } from '../src/learn/progress';
import { assess } from '../src/screens/stats';

const spec = (id: string) => LESSONS.find((l) => l.id === id)!.spec;
const ten = (m: Partial<Rep>): Rep[] => Array.from({ length: 10 }, (_, i) => ({ n: i + 1, start: 0, bottom: 600, end: 1500, seenBy: 'camera', lowAngle: 88, lineOff: 8, downMs: 1000, upMs: 700, shake: null, headTilt: null, flaw: null, ...m }));
const clean = (id: string, reps: Rep[]) => reps.filter((r) => assess(spec(id).rules, r).outcome === 'good').length;

it('calls quick push-ups in baggy trousers clean, and keeps the third star for a slow way down', () => {
  const quick = ten({ downMs: 620, lineOff: 24, lowAngle: 101 });
  expect(clean('pushup-all', quick)).toBe(10);
  expect(judge(spec('pushup-all'), quick).stars).toBe(2);
  expect(judge(spec('pushup-all'), ten({})).stars).toBe(3);
});

it('still sees a clear fault', () => {
  for (const m of [{ lineOff: 35 }, { lowAngle: 125 }, { flaw: 'Half way down' }]) expect(clean('pushup-all', ten(m))).toBe(0);
});

it('asks for a slow way down in the lesson about it', () => { expect(clean('pushup-slow', ten({ downMs: 620 }))).toBe(0); });
