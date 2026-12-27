import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { issue } from '../src/app/sensors';
import { inPosition } from '../src/moves';

const frames = (a: Athlete, from = 0) => Array.from({ length: Math.floor((a.end - from) / 40) }, (_, i) => a.body(from + i * 40).frame);

// Rishith bent for a jump with his back nearly level, and the page no longer saw him standing.
it('on two feet counts as standing, however deep the crouch and however level the back', () => {
  for (const kind of ['broadjump', 'highjump'] as const) {
    const all = frames(new Athlete(kind, 0).to(null, 500).jump({ low: 60 }).to(null, 500).bendDown(1200).to(null, 500));
    expect(all.filter((f) => inPosition(f, 'standing') !== true)).toHaveLength(0);
  }
});

it('nobody on two feet is told to stand up, and a push-up is not standing', () => {
  const bent = frames(new Athlete('squat', 0).to(null, 300).bendDown(1200).bendDown(1800)), push = new Athlete('pushup', 0).intoPosition(), from = push.end, down = frames(push.rep().rep(), from);
  expect(bent.map((f) => issue(f, null, true, {})).filter(Boolean)).toEqual([]);
  expect(down.filter((f) => inPosition(f, 'standing'))).toHaveLength(0);
  expect(new Set(down.map((f) => issue(f, null, true, {})))).toEqual(new Set(['Stand up straight.']));
});
