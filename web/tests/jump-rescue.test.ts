import { describe, expect, it, vi } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import type { Feel } from '../src/feel';
import { savedPath } from '../src/goal';
import { newProgress } from '../src/learn';
import { dayPlan, startDays, tickWarmUp } from '../src/learn/days';
import { Play } from '../src/play';
import { dice } from './flow-noise';
import { randomPlan } from './jump.study';
import { webFilm } from './web-camera';

/** Go from the warm-up button through the camera and the first measured try. */
function dayOne(replay: () => boolean | void) {
  const path = savedPath('jump further'), date = new Date();
  const warm = startDays(newProgress(), path, date);
  const p = tickWarmUp(warm, dayPlan(path, warm, date), date);
  const step = dayPlan(path, p, date).today.step!;
  const lesson = path.lessons.find(l => l.id === step.lesson)!;
  const measured = vi.fn(), done = vi.fn(), onJump = vi.fn(), save = vi.fn(() => true);
  const sound = { measured, lessonDone: done, ready() {}, rep() {}, moment() {} } as unknown as Feel;
  const play = new Play({ sound, onJump, save, height: () => 178, draw() {},
    stage(m) { if (m.k === 'replay') return replay(); },
  });
  play.open(p, [{ ...lesson, spec: { ...lesson.spec, sets: 1, repsPerSet: 1 } }]);
  play.session.choose(lesson.id);
  play.session.start();
  const d = dice(9), a = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1300);
  const frames = webFilm(a, a.end, { fps: 20, jitter: 0.018, drop: 0.04, strict: true }, d);
  for (const f of frames) {
    play.tick(f.t);
    play.body(f);
  }
  return { play, measured, done, save, onJump, now: a.end };
}

describe('a measured jump can finish without waiting for graphics', () => {
  it('delivers the result and the number immediately when the court is unavailable', () => {
    const { play, measured, done, save, onJump } = dayOne(() => false);
    expect(play.session.state).toMatchObject({ phase: 'result', game: { rep: 1 } });
    expect(play.replay).toBeNull();
    expect(measured).toHaveBeenCalledExactlyOnceWith(Math.round(play.lastClip()!.rep.distanceCm!), false);
    expect(done).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it('recovers a stalled stage and still reads the measured number once', () => {
    const { play, measured, done, now } = dayOne(() => {});
    expect(play.replay).not.toBeNull();
    play.tick(now + 12_000);
    expect(play.replay).toBeNull();
    play.moment('number');
    play.moment('end');
    expect(measured).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('allows a slow replay to finish while it is making progress', () => {
    const { play, measured, done, now } = dayOne(() => {});
    play.tick(now + 9000);
    play.moment('takeoff');
    play.tick(now + 13_000);
    expect(play.replay).not.toBeNull();
    play.moment('number');
    play.moment('end');
    play.tick(now + 14_000);
    expect(play.replay).toBeNull();
    expect(measured).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
