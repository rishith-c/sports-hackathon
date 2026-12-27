import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { madeUpFoot } from '../src/air/madeup-foot';
import type { Feel } from '../src/feel';
import type { AirSample } from '../src/head';
import { newProgress } from '../src/learn';
import { Play } from '../src/play';

/** The page's logic with an AirPod on the foot, 25 readings a second, all made up. */
function table() {
  const play = new Play({ stage: (m) => { if (m.k === 'replay') end = now + 2000; }, sound: new Proxy({}, { get: () => () => {} }) as unknown as Feel, height: () => 178, save: () => true, draw() {} });
  let now = 20_000, end = Infinity;
  play.wearing = 'foot';
  play.open(newProgress());
  play.tick(now);
  return {
    play, now: () => now,
    run(ms: number, air: AirSample[], each?: (t: number) => void) {
      const queue = [...air];
      for (const stop = now + ms; now < stop; now += 20) {
        if (now >= end) { end = Infinity; play.moment('end'); }
        while (queue.length && queue[0].t <= now) play.air(queue.shift()!);
        each?.(now);
        // As the page does without a camera.
        if (!each && now % 100 === 0) play.session.cameraLost();
        play.tick(now);
      }
    },
  };
}
const jumps = (from: number, plans: Parameters<typeof madeUpFoot>[0][]) => plans.flatMap((p, i) => madeUpFoot(p, { from: from + i * 4200, seed: i + 3 }));

it('the foot alone plays a whole game with no camera', () => {
  const t = table();
  t.play.footJumps();
  t.play.session.start();
  t.run(16_000, jumps(t.now() + 1500, [{ distanceCm: 170 }, { distanceCm: 190, toesUp: -15 }, { distanceCm: 210 }]));
  const s = t.play.session.state;
  if (s.phase !== 'result') throw new Error(`${s.phase}, ${'reps' in s ? s.reps.length : ''}`);
  expect(s.nothing).toBeNull();
  expect(s.reps.map((r) => r.seenBy)).toEqual(['airpods', 'airpods', 'airpods']);
  s.reps.forEach((r, i) => expect(Math.abs(r.distanceCm! - [170, 190, 210][i])).toBeLessThan(25));
  expect(t.play.foot).toHaveLength(3);
  expect(t.play.footCue).not.toBeNull();
});

it('never asks for the camera while the foot is felt, and stops when the AirPod is gone', () => {
  const t = table();
  t.play.footJumps();
  t.play.session.start();
  t.run(3800, jumps(t.now(), [{ distanceCm: 180 }]).slice(0, 100));
  expect(t.play.stuck).toBeNull();
  expect(t.play.handOnly).toBe(true);
  t.run(6000, []);
  expect(t.play.session.state.phase).toBe('getReady');
  expect(t.play.stuck).not.toBeNull();
});

it('camera and foot see one jump, and it counts once, with the distance of the camera', () => {
  const t = table(), a = new Athlete('broadjump', t.now()).to(null, 2500);
  for (let i = 0; i < 2; i++) { a.jump().to(null, 1500).walk(-1.8).to(null, 4000); }
  const still = madeUpFoot({}, { from: 0 })[2], felt = a.jumps.map((j, i) => madeUpFoot({ distanceCm: 160, airMs: j.landed - j.takeoff }, { from: j.takeoff - 1200, seed: i + 5 }));
  // Between the jumps the foot rests.
  const air = felt.flat();
  for (let at = t.now(); at < a.end; at += 40) if (!felt.some((f) => at > f[0].t - 30 && at < f.at(-1)!.t + 30)) air.push({ ...still, t: at });
  air.sort((x, y) => x.t - y.t);
  t.play.learn('broadjump');
  t.play.session.start();
  const clips = new Set<number>(), counted: number[] = [], foot = new Set<number>();
  let sent = t.now();
  t.run(a.end - t.now() - 50, air, (now) => {
    for (; sent <= now; sent += 1000 / 30) t.play.body(a.body(sent).frame);
    const s = t.play.session.state, clip = t.play.lastClip();
    if (clip) clips.add(clip.land);
    t.play.foot.forEach((j) => foot.add(j.land));
    if ('reps' in s) s.reps.forEach((r) => counted.push(r.end));
  });
  expect(clips.size).toBe(2);
  // Also the second one, whose news comes when the game is over.
  expect(foot.size).toBe(2);
  expect(Math.abs([...foot][0] - [...clips][0])).toBeLessThan(150);
  expect(new Set(counted).size).toBe(2);
  expect(t.play.loop).toMatchObject({ step: 'weakest', done: 2 });
  expect(t.play.loop!.before!.cm).toBeGreaterThan(100);
}, 30_000);
