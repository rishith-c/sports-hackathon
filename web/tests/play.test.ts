import { describe, expect, it } from 'vitest';
import type { ToStage } from '../../mobile/src/link';
import type { Feel } from '../src/feel';
import { savedPath } from '../src/goal';
import { LESSONS, newProgress, type Lesson, type Progress } from '../src/learn';
import { MadeUp } from '../src/madeup';
import { isActive, Play } from '../src/play';

/** Runs the whole page logic on a made-up clock, with the made-up player in front of the camera. */
function table(height: number | null = 178) {
  const said: string[] = [], shown: ToStage[] = [], saves: Progress[] = [];
  const sound = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { said.push([k, ...a.filter((x) => x !== undefined && x !== null)].join(' ')); } }) as unknown as Feel;
  let end = Infinity;
  const play = new Play({ stage: (m) => { shown.push(m); if (m.k === 'replay') end = now + 3000; }, sound, height: () => height, save: (p) => { saves.push(p); }, draw() {} });
  const player = new MadeUp((f) => play.body(f));
  let now = 10_000;
  const run = (ms: number, until: () => boolean = () => false, there = true) => {
    for (const stop = now + ms; now < stop && !until(); now += 20) {
      if (now >= end) { end = Infinity; play.moment('end'); }
      if (there) player.step(now, play.session.state, !!play.replay);
      play.tick(now);
    }
  };
  return { play, said, shown, saves, run, now: () => now };
}
/** Jumps are only taught by the path a goal gives. */
const GOALS = { broadjump: 'jump further', highjump: 'jump higher' };
function lessonOf(exercise: string): Lesson {
  const lessons = exercise in GOALS ? savedPath(GOALS[exercise as keyof typeof GOALS]).lessons : LESSONS;
  return lessons.find((l) => l.spec.exercise === exercise && l.needs === 'camera')!;
}

describe('one whole game, from the lesson to the stars', () => {
  for (const exercise of ['broadjump', 'highjump', 'pushup', 'squat']) {
    const lesson = lessonOf(exercise);
    it(`${exercise}: every rep is counted once and measured`, () => {
      const t = table();
      t.play.open(newProgress(), [lesson]);
      t.play.session.choose(lesson.id);
      t.play.session.start();
      t.run(240_000, () => t.play.session.state.phase === 'result' && !t.play.replay);
      const s = t.play.session.state;
      expect(s.phase).toBe('result');
      if (s.phase !== 'result') return;
      const { sets, repsPerSet, rules } = s.lesson.spec, jumps = exercise.endsWith('jump');
      expect(s.reps).toHaveLength(sets * repsPerSet);
      expect(s.reps.every((r) => rules.filter((x) => !['shake', 'headTilt', 'impact'].includes(x.metric)).every((x) => r[x.metric] != null))).toBe(true);
      expect(t.shown.filter((m) => m.k === 'replay')).toHaveLength(jumps ? sets * repsPerSet : 0);
      expect(t.shown.at(-1)).toEqual({ k: 'scene', name: 'result' });
      expect(t.saves).toHaveLength(1);
      expect(t.said.filter((x) => x.startsWith('rep '))).toHaveLength(sets * repsPerSet);
      expect(t.said.at(-1)).toBe('lessonDone');
    });
  }
});

it('a broad jump without the player’s height has no distance', () => {
  const t = table(null), lesson = lessonOf('broadjump');
  t.play.open(newProgress(), [lesson]);
  t.play.session.choose(lesson.id);
  t.play.session.start();
  t.run(60_000, () => !!t.play.replay);
  const s = t.play.session.state;
  expect('reps' in s && s.reps[0].distanceCm).toBeNull();
  expect('reps' in s && s.reps[0].flightMs).toBeGreaterThan(300);
});

it('says when it cannot see anyone, and leaving clears the game', () => {
  const t = table(), lesson = lessonOf('broadjump');
  t.play.open(newProgress(), [lesson]);
  t.play.session.choose(lesson.id);
  t.play.session.start();
  // The camera or the tracking is only starting: nobody is missing yet.
  t.run(4000, undefined, false);
  expect(t.said).not.toContain('cantSeeYou');
  t.play.picture(t.now());
  t.run(4000, undefined, false);
  expect(t.play.session.state.phase).toBe('getReady');
  expect(t.said).toContain('cantSeeYou');
  t.run(60_000, () => !!t.play.replay);
  t.play.session.stop();
  expect(isActive(t.play.session.state)).toBe(false);
  expect(t.play.replay).toBeNull();
  expect(t.shown.at(-1)).toEqual({ k: 'scene', name: 'plan' });
});

describe('when the Mac stalls', () => {
  const start = () => {
    const t = table(), lesson = lessonOf('broadjump');
    t.play.open(newProgress(), [lesson]);
    t.play.session.choose(lesson.id);
    t.play.session.start();
    t.run(8000, () => t.play.session.state.phase === 'playing');
    return t;
  };
  it('waits 1.2 seconds without pictures and goes on with the game', () => {
    const t = start();
    t.run(1200, undefined, false);
    expect(t.play.session.state.phase).toBe('playing');
    t.run(200);
    expect(t.play.session.state.phase).toBe('playing');
  });
  it('asks the player to come back after 1.5 seconds', () => {
    const t = start();
    t.run(1700, undefined, false);
    expect(t.play.session.state.phase).toBe('getReady');
  });
  it('shows the last jump again when asked', () => {
    const t = start();
    t.run(60_000, () => t.play.session.state.phase === 'result' && !t.play.replay);
    const clip = t.play.lastClip(), replays = () => t.shown.filter((m) => m.k === 'replay').length, before = replays();
    t.play.again();
    expect([t.play.replay === clip, replays()]).toEqual([true, before + 1]);
    t.play.moment('end');
    t.run(1500);
    expect(t.play.replay).toBe(null);
    expect(t.play.session.state.phase).toBe('result');
  });
});

it('asks for a step back only between jumps, and as soon as a body is there without its legs', () => {
  const t = table(), lesson = lessonOf('broadjump'), player = new MadeUp((f) => {
    // Right in front of the laptop: the legs are under the picture.
    const picture = f.joints.flatMap((_, i) => (i % 3 ? [] : [1, i > 69 ? 1.4 : 0.5, 1]));
    t.play.body({ ...f, picture });
  });
  t.play.open(newProgress(), [lesson]);
  t.play.session.choose(lesson.id);
  t.play.session.start();
  t.run(60_000, () => !!t.play.lastClip());
  expect(t.play.replay).not.toBeNull();
  expect(t.play.back).toBe(false);
  t.run(20_000, () => !t.play.replay);
  t.run(1000);
  expect(t.play.back).toBe(false);
  const from = t.now();
  while (!t.play.back && t.now() < from + 3000) { player.step(t.now(), t.play.session.state, false); t.run(20, undefined, false); }
  expect(t.play.back).toBe(true);
  expect(t.now() - from).toBeLessThan(700);
});
