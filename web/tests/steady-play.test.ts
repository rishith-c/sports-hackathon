import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import type { ToStage } from '../../mobile/src/link';
import type { Feel } from '../src/feel';
import { newProgress } from '../src/learn';
import { Play } from '../src/play';
import { Steady } from '../src/steady';
import type { PoseFrame } from '../src/types';
import { dice } from './flow-noise';
import { webFilm } from './web-camera';

/**
 * The tracker is often unsure of the legs until just before a jump. The steadied figure then keeps calm legs of its own for half a second
 * and more, and four of eight real films of a broad jump gave no jump at all. So the page measures the tracker's frame and draws the other.
 */
function jumpWithLateLegs(measured: 'tracker' | 'figure') {
  const a = new Athlete('broadjump', 0).to(null, 5000).jump().to(null, 2500), t = a.jumps[0], shown: ToStage[] = [], steady = new Steady();
  const play = new Play({ stage: (m) => { shown.push(m); }, sound: new Proxy({}, { get: () => () => {} }) as unknown as Feel, height: () => 178, save: () => true, draw() {} });
  play.open(newProgress());
  play.tick(0);
  play.learn('broadjump');
  play.session.start();
  let cm: number | null = null, same = 0;
  for (const whole of webFilm(a, a.end, { fps: 30, jitter: 0.012, drop: 0.02 }, dice(4))) {
    const picture = [...whole.picture!];
    if (whole.t > t.takeoff - 1800 && whole.t < t.takeoff - 450) for (let i = 25; i < 33; i++) picture[i * 3 + 2] = 0.05;
    const f: PoseFrame = { ...whole, picture }, g = steady.push(f, f.t)!;
    if (measured === 'tracker') play.body(f, undefined, g); else play.body(g);
    if (shown.some((m) => m.k === 'pose' && m.f === f)) same++;
    play.tick(f.t);
    cm ??= play.lastClip()?.rep.distanceCm ?? null;
  }
  return { cm, same };
}

it('a jump is measured on the tracker’s own frame, and only the steadied body is drawn', () => {
  expect(jumpWithLateLegs('tracker')).toEqual({ cm: expect.any(Number), same: 0 });
  expect(jumpWithLateLegs('figure').cm).toBeNull();
});
