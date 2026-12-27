import { expect, it } from 'vitest';
import { HitFinder } from '../src/hits';
import { DoubleTap } from '../src/head';

/** Made-up numbers at 25 readings a second, as real AirPods send them. */
const run = (ms: number, turn: (t: number) => number) => Array.from({ length: ms / 40 }, (_, i) => ({ t: i * 40, turn: turn(i * 40) }));
const bump = (t: number, at: number, wide: number, high: number) => (Math.abs(t - at) < wide ? high * Math.cos(((t - at) / wide) * (Math.PI / 2)) : 0);

it('two punches with an AirPod in the fist are two hits, and a waving hand is none', () => {
  const count = (turn: (t: number) => number) => { const f = new HitFinder('punch'); return run(5000, turn).filter((s) => f.push({ t: s.t, speed: s.turn })).length; };
  expect(count((t) => 8 + bump(t, 1000, 130, 620) + bump(t, 1330, 150, 380) + bump(t, 2600, 130, 580) + bump(t, 2930, 150, 360))).toBe(2);
  expect(count((t) => 60 + 100 * Math.abs(Math.sin(t / 300)))).toBe(0);
});

it('two stamps are felt, one stamp and slow steps are not', () => {
  const felt = (at: number[], g: number) => { const d = DoubleTap.stamps(); return run(6000, () => 0).filter(({ t }) => d.feel({ t, push: [0, 0, 0.03 + at.reduce((a, x) => a + bump(t, x, 90, g), 0)] } as never)).length; };
  expect(felt([1000, 1700], 2.5)).toBe(1);
  expect(felt([1000], 2.5)).toBe(0);
  expect(felt([1000, 1700], 0.4)).toBe(0);
});
