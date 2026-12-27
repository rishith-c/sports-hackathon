import { describe, expect, it } from 'vitest';
import { Athlete, GOOD_JUMP, type JumpPlan, KEY, shift } from '../../mobile/src/flow/athlete';
import type { Feel } from '../src/feel';
import { newProgress } from '../src/learn';
import type { LoopState, LoopStep } from '../src/loop';
import { Play } from '../src/play';
import { dice } from './flow-noise';

/** A made-up player in front of the page's logic. `plan` says how the n-th jump of a step goes. Each joint is off by about 1 cm, new in every picture. */
function walk(kind: 'broadjump' | 'highjump', plan: (step: LoopStep, n: number, round: number) => Partial<JumpPlan>, seed = 1, camera = true) {
  const d = dice(seed), said: string[] = [], tries: (string | null)[] = [], steps: string[] = [];
  let now = 10_000, end = Infinity, a: Athlete | null = null, sent = 0, asked = '', saves = 0;
  const sound = new Proxy({}, { get: (_, k) => (...x: unknown[]) => { said.push([k, ...x].join(' ')); } }) as unknown as Feel;
  const play: Play = new Play({ stage: (m) => { if (m.k === 'replay') end = now + 3000; }, sound, height: () => 178.5, save: () => { saves++; }, draw() {}, onTry: (t) => tries.push(t.verdict) });
  play.open(newProgress());
  play.learn(kind);
  const loop = (): LoopState => play.loop!;
  /** Until a card or the end. The page's lesson screen has a Start button, and so has this one. */
  const run = (ms = 240_000) => {
    for (const stop = now + ms; now < stop; now += 20) {
      if (now >= end) { end = Infinity; play.moment('end'); }
      const s = play.session.state, { step, done, round } = loop();
      if (steps.at(-1) !== `${round} ${step}`) steps.push(`${round} ${step}`);
      if (step === 'weakest' || step === 'result') return;
      if (s.phase === 'lesson') { play.session.start(); a = null; }
      if (s.phase === 'getReady' || s.phase === 'playing') {
        a ??= new Athlete(kind, now, shift(KEY.stand, 0));
        const key = `${round} ${step} ${done}`;
        if (s.phase === 'playing' && !play.replay && key !== asked && now > a.end) {
          asked = key;
          const from = a.pose(a.end).ankle[0];
          a.until(now).to(null, 900).jump(plan(step, done, round));
          a.to(null, 1500).walk(from - a.pose(a.end).ankle[0]);
        }
        if (now - sent > 1500) sent = now;
        for (; sent <= now; sent += 1000 / 30) { 
          const { frame } = a.body(sent), joints = frame.joints.map((v) => v + d.normal() * 0.006);
          // A camera 3.5 m away and 1 m up, side on.
          const picture = joints.flatMap((_, i) => (i % 3 ? [] : [8 / 9 + (1.4 * (joints[i] - 0.8)) / (3.5 - joints[i + 2]), 0.5 - (1.4 * (joints[i + 1] - 1)) / (3.5 - joints[i + 2]), 1]));
          play.body({ ...frame, joints, ...(camera && { picture }) });
        }
      } else a = null;
      play.tick(now);
    }
    throw new Error(`stopped at ${JSON.stringify(loop())}, session ${play.session.state.phase}`);
  };
  return { play, loop, run, said, tries, steps, saves: () => saves };
}

const good = GOOD_JUMP.broadjump, stiff = { ...good, land: 150, speed: 2.3 };

describe('learning a jump, round after round', () => {
  it('takes a player who really improves from two jumps to a better one', () => {
    const t = walk('broadjump', (step, n) => (step === 'before' ? stiff : step === 'drill' ? { ...stiff, land: 150 - 18 * (n + 1) } : { ...good, land: 96, speed: 2.9 }));
    t.run();
    expect(t.loop()).toMatchObject({ step: 'weakest', thing: { metric: 'landAngle', target: 115, met: false }, nothing: null });
    expect(t.loop().thing!.value).toBeGreaterThan(130);
    expect(t.loop().before!.cm).toBeGreaterThan(100);
    t.play.go();
    t.run();
    const { before, after, won, tries } = t.loop();
    expect(t.steps).toEqual(['1 before', '1 weakest', '1 drill', '1 after', '1 result']);
    expect(tries).toHaveLength(3);
    expect(t.tries).toEqual(tries.map((x) => x.verdict));
    expect(tries.filter((x) => x.verdict === 'better').length).toBeGreaterThanOrEqual(2);
    expect(tries.some((x) => x.verdict === 'worse')).toBe(false);
    expect(won).toEqual({ cm: 'better', thing: 'better' });
    expect(after!.cm! - before!.cm!).toBeGreaterThan(Math.hypot(before!.cmOff!, after!.cmOff!));
    // The next weakest thing, without two more jumps, and it is not the same one again.
    t.play.go();
    expect(t.loop()).toMatchObject({ round: 2, step: 'weakest' });
    expect(t.loop().thing!.metric).not.toBe('landAngle');
    expect(t.loop().before!.cm).toBe(after!.cm);
  }, 60_000);

  it('never says better to a player who does not improve', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const d = dice(50 + seed), t = walk('broadjump', () => ({ ...stiff, land: 150 + d.between(-3, 3), speed: 2.3 + d.between(-0.05, 0.05) }), seed, seed % 2 > 0);
      t.run();
      t.play.go();
      t.run();
      expect(t.loop().step).toBe('result');
      expect(t.loop().won).toEqual({ cm: 'same', thing: 'same' });
      expect(t.tries).toEqual(['same', 'same', 'same']);
    }
  }, 60_000);

  it('says worse when it got worse', () => {
    const t = walk('broadjump', (step) => (step === 'after' ? { ...stiff, land: 172, speed: 1.5, flightMs: 400 } : { ...stiff, land: 135 }));
    t.run(); t.play.go(); t.run();
    expect(t.loop().won!.cm).toBe('worse');
  }, 60_000);

  it('works for the high jump, and ends when the player goes somewhere else', () => {
    const t = walk('highjump', (step) => ({ ...GOOD_JUMP.highjump, low: step === 'before' ? 128 : 88 }));
    t.run();
    expect(t.loop().thing).toMatchObject({ metric: 'lowAngle' });
    t.play.go(); t.run();
    expect(t.loop().won!.thing).toBe('better');
    t.play.session.back();
    expect(t.play.loop).toBeNull();
  }, 60_000);
});
