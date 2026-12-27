import { describe, expect, it } from 'vitest';
import { findMove } from '../src/moves';
import { careFor, playerIn } from '../server/goal/path';
import { savedKey } from '../server/goal/saved';
import { answers, back, begin, forPlan, fromFeet, GOALS, LEAST, MOST, next, PATH, readCm, skip, toFeet, type Answers, type Flow } from '../src/ui/start';

const say = (f: Flow, given: Partial<Answers>): Flow => ({ ...f, given: { ...f.given, ...given } });
const ALL: Answers = { goal: 'Push-ups', heightCm: 178, level: 'athlete', minutes: 15, camera: 'mac' };

describe('the first visit', () => {
  it('asks five questions, one at a time, and gives every answer at the end', () => {
    let f = begin();
    for (const [i, key] of (['goal', 'heightCm', 'level', 'minutes', 'camera'] as const).entries()) {
      expect(f.at).toBe(i);
      expect(next(f), 'no answer, no next page').toBe(f);
      f = next(say(f, { [key]: ALL[key] }));
    }
    expect(f.at).toBe(PATH);
    expect(answers(f)).toEqual(ALL);
    expect(next(f)).toBe(f);
  });

  it('can be skipped at every question, and never makes up a height', () => {
    let f = begin();
    for (let i = 0; i < PATH; i++) f = skip(f);
    expect(f.at).toBe(PATH);
    expect(answers(f)).toEqual({ goal: 'Jump further', heightCm: null, level: 'regular', minutes: 10, camera: 'iphone' });
    expect(skip(f)).toBe(f);
  });

  it('keeps the answers when they go back, and takes one back when it is skipped then', () => {
    let f: Flow = { at: 3, given: { goal: 'Squats', heightCm: 165, level: 'new' } };
    f = back(back(f));
    expect(f).toEqual({ at: 1, given: { goal: 'Squats', heightCm: 165, level: 'new' } });
    expect(next(f).at).toBe(2);
    f = skip(f);
    expect(answers(f)).toMatchObject({ goal: 'Squats', heightCm: null, level: 'new' });
    expect(back(begin()).at).toBe(0);
  });

  it('tells the path writer how good they are, without changing which movement it is', () => {
    for (const goal of GOALS) {
      expect(playerIn(forPlan({ goal, level: 'new' }))).toBe('beginner');
      expect(playerIn(forPlan({ goal, level: 'regular' }))).toBe(null);
      expect(playerIn(forPlan({ goal, level: 'athlete' }))).toBe('athlete');
      for (const level of ['new', 'athlete'] as const) {
        expect(savedKey(forPlan({ goal, level }))).toBe(savedKey(goal));
        expect(careFor(forPlan({ goal, level }))).toEqual(careFor(goal));
      }
    }
    expect(findMove('Push-ups')).toMatchObject({ id: 'pushup' });
  });
});

describe('the height', () => {
  it('reads centimetres the way people write them, and only from 120 to 220', () => {
    expect(['178', ' 178 ', '178,4', '1.78', '1,78', '120', '220'].map(readCm)).toEqual([178, 178, 178, 178, 178, 120, 220]);
    expect(['', ' ', '1', '17', '119', '221', '5\'10', 'tall', '-170', 'Infinity'].map(readCm)).toEqual(Array(10).fill(null));
  });

  it('reads feet and inches', () => {
    expect([fromFeet(5, 10), fromFeet(6, 0), fromFeet(3, 11), fromFeet(7, 3)]).toEqual([178, 183, LEAST, MOST]);
    expect([fromFeet(3, 10), fromFeet(7, 4), fromFeet(5, 12), fromFeet(5, -1), fromFeet(NaN, 4), fromFeet(5, NaN)]).toEqual(Array(6).fill(null));
  });

  it('writes every height in feet without a 12th inch, at most half an inch off', () => {
    expect(toFeet(178)).toEqual({ feet: 5, inches: 10 });
    expect(toFeet(182)).toEqual({ feet: 6, inches: 0 });
    for (let cm = LEAST; cm <= MOST; cm++) {
      const { feet, inches } = toFeet(cm), again = fromFeet(feet, inches);
      expect(inches).toBeLessThan(12);
      expect(Math.abs(again! - cm), `${cm} cm`).toBeLessThanOrEqual(2);
    }
  });
});
