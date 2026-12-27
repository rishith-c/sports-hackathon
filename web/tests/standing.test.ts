import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { inPosition, MOVES, notReady } from '../src/moves';

const frames = (a: Athlete, from = 0) => Array.from({ length: Math.floor((a.end - from) / 40) }, (_, i) => a.body(from + i * 40).frame);

// Rishith bent for a jump with his back nearly level, and the page no longer saw him standing.
it('on two feet counts as standing, however deep the crouch and however level the back', () => {
  for (const kind of ['broadjump', 'highjump'] as const) {
    const all = frames(new Athlete(kind, 0).to(null, 500).jump({ low: 60 }).to(null, 500).bendDown(1200).to(null, 500));
    expect(all.filter((f) => inPosition(f, 'standing') !== true)).toHaveLength(0);
  }
});

it('a push-up is not standing, and nothing starts from a crouch', () => {
  const push = new Athlete('pushup', 0).intoPosition(), from = push.end;
  expect(frames(push.rep().rep(), from).filter((f) => inPosition(f, 'standing'))).toHaveLength(0);
  const bent = frames(new Athlete('squat', 0).to(null, 300).bendDown(1200)).map((f) => notReady(f, MOVES.squat));
  expect(bent[0]).toBeNull();
  expect(bent).toContain('Stand up straight.');
});
