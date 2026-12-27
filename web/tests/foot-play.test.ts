import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { madeUpFoot } from '../src/air/madeup-foot';
import type { Rule } from '../src/contract';
import type { Feel } from '../src/feel';
import type { AirSample } from '../src/head';
import { type Lesson, newProgress } from '../src/learn';
import { Play } from '../src/play';
import { doNow, gameView, landsAfter } from '../src/ui/game';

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
/** Six strides one after the other, then standing, out of one stride. */
const walk = (stride: AirSample[], from: number) => { const part = stride.filter((x) => x.t >= from + 1000 && x.t < from + 1900);
  return [...stride.filter((x) => x.t < from + 1000), ...[0, 1, 2, 3, 4, 5].flatMap((n) => part.map((x) => ({ ...x, t: x.t + n * 900 }))), ...stride.filter((x) => x.t >= from + 1900).map((x) => ({ ...x, t: x.t + 4500 }))]; };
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
  // As on the AirPods page: it sends already.
  t.play.air(madeUpFoot({}, { from: t.now() - 200 })[0]);
  t.play.footJumps();
  t.play.session.start();
  expect(t.play.session.state.message).toBe('Stand still with the AirPod on your foot.');
  t.run(3800, jumps(t.now(), [{ distanceCm: 180 }]).slice(0, 100));
  expect(t.play.stuck).toBeNull();
  expect(t.play.handOnly).toBe(true);
  expect(t.play.byFoot).toBe(true);
  t.run(6000, []);
  expect(t.play.session.state.phase).toBe('getReady');
  expect(t.play.byFoot).toBe(false);
  // It names what stopped, and not the camera.
  expect(t.play.stuck).toMatchObject({ gone: true });
  expect(doNow(t.play.stuck!)).toMatch(/AirPod stopped/);
});

/** A lesson of the path with this one rule. */
const lesson = (metric: Rule['metric'], value: number): Lesson => ({ id: 'one-rule', title: 'One rule', teaches: '', how: [], needs: 'camera', optional: false, xp: 0,
  spec: { title: 'One rule', goal: 'Jump further', exercise: 'broadjump', sets: 1, repsPerSet: 3, restSeconds: 0, why: '', rules: [{ metric, is: 'atLeast', value, cue: 'Again', points: 100 }] } });
const three = (from: number) => jumps(from + 1500, [{ distanceCm: 170 }, { distanceCm: 190 }, { distanceCm: 210 }]);

it('a lesson about the arms waits for the camera: the foot uses up none of its tries', () => {
  const t = table();
  t.play.session.begins(lesson('armSwing', 30));
  t.run(16_000, three(t.now()));
  expect(t.play.session.state).toMatchObject({ phase: 'getReady', reps: [] });
  expect(t.play.byFoot).toBe(false);
  // The AirPod still sends, so nothing is said about it.
  expect(t.play.stuck).toMatchObject({ why: 'camera' });
  expect(t.play.stuck!.gone).toBeFalsy();
  const far = table();
  far.play.session.begins(lesson('distanceCm', 150));
  far.run(16_000, three(far.now()));
  expect(far.play.session.state).toMatchObject({ phase: 'result', nothing: null });
});

it('an AirPod that sends no direction leaves the jump to the camera', () => {
  const t = table();
  t.play.footJumps();
  t.run(9000, three(t.now()).map((s) => ({ ...s, q: undefined })));
  expect(t.play.byFoot).toBe(false);
  expect(t.play.session.state).toMatchObject({ phase: 'getReady', reps: [] });
  expect(t.play.missed).toBeNull();
  expect(t.play.stuck).toMatchObject({ why: 'camera' });
});

it('says that a jump did not count only after a real flight, not when he steps back', () => {
  const told = (air: (from: number) => AirSample[]) => {
    const t = table();
    t.play.footJumps();
    t.run(9000, air(t.now() + 1500));
    return t.play.missed;
  };
  for (let seed = 1; seed < 9; seed++) {
    expect(told((from) => madeUpFoot({ distanceCm: 40, airMs: 380, tucked: 65, toesUp: 18 }, { from, seed })), `step ${seed}`).toBeNull();
    expect(told((from) => madeUpFoot({ distanceCm: -28, airMs: 260, tucked: 60, toesUp: 0 }, { from, seed })), `stamp ${seed}`).toBeNull();
    // A stride of 133 cm and five more: he walks back to the start.
    expect(told((from) => walk(madeUpFoot({ distanceCm: 105, airMs: 420, tucked: 62, toesUp: 18 }, { from, seed }), from)), `walk ${seed}`).toBeNull();
  }
  // A jump of 190 cm, and then he walks on.
  const on = (from: number) => { const j = madeUpFoot({ distanceCm: 190 }, { from, seed: 3 }), stride = madeUpFoot({ distanceCm: 105, airMs: 420, tucked: 62, toesUp: 18 }, { from, seed: 3 }).filter((x) => x.t >= from + 1000 && x.t < from + 1900);
    return [...j.filter((x) => x.t < from + 2000), ...[0, 1, 2].flatMap((n) => stride.map((x) => ({ ...x, t: x.t + 1000 + n * 900 }))), ...j.filter((x) => x.t >= from + 2000).map((x) => ({ ...x, t: x.t + 2700 }))]; };
  expect(told(on)).toBe('Stand still after you land. That one did not count.');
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

it('the number of a felt jump lands at once, because it has no replay, and says how far it can be off', () => {
  const t = table();
  t.play.footJumps();
  t.run(5200, jumps(t.now() + 1500, [{ distanceCm: 180 }]));
  const s = t.play.session.state;
  if (!('reps' in s)) throw new Error(s.phase);
  const [rep] = s.reps, cm = Math.round(rep.distanceCm!);
  expect(landsAfter('broadjump', rep)).toBeNull();
  expect(landsAfter('broadjump', { ...rep, seenBy: 'camera' })).toBeGreaterThan(5000);
  expect(gameView(s.lesson.spec, s.game, s.reps, true, true)).toMatchObject({ number: String(cm), unit: `cm, give or take ${t.play.foot[0].distanceCm!.off}` });
  expect(gameView(s.lesson.spec, { ...s.game, last: { ...rep, seenBy: 'camera' } }, s.reps, true, true).unit).toBe('cm');
});
