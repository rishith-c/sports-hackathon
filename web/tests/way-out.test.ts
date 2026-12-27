import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import type { ToStage } from '../../mobile/src/link';
import type { Active } from '../src/app';
import type { Feel } from '../src/feel';
import { savedPath } from '../src/goal';
import { currentLesson, LESSONS, newProgress, type Lesson, type Progress } from '../src/learn';
import { Hitter } from '../src/madeup-hits';
import { isActive, Play } from '../src/play';
import { SPORTS } from '../src/sports';
import { J, type PoseFrame } from '../src/types';
import { dice } from './flow-noise';

/** What the camera gives: a player at a desk, nobody, or no picture at all. */
type Case = 'desk' | 'nobody' | 'dark';
const LEGS = [J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];

/** Head and chest only: he sits, leans, looks about and lifts his hands. The model gives him legs all the same, under the picture, here even with a high score. */
function atDesk(t: number, r = dice(Math.round(t)), score = 0.7): PoseFrame {
  const f = new Athlete('squat', 0, KEY.stand).body(1000).frame, up = 0.12 * Math.sin(t / 900) + 0.1 * Math.max(0, Math.sin(t / 400)) ** 6, lean = 0.15 * Math.sin(t / 1300);
  const joints = f.joints.map((v, i) => v + (i % 3 === 1 ? up : i % 3 === 0 ? lean : 0) + r.normal() * 0.02);
  const picture = Array.from({ length: 33 }, (_, i) => [0.9 + lean, LEGS.includes(i as 23) ? 1.1 + (i - 23) * 0.08 : 0.3 + (i > 10 ? 0.3 : 0), LEGS.includes(i as 23) ? score : 0.95]).flat();
  return { t, joints, footHeight: up, picture };
}

function table(lessons: Lesson[], progress = newProgress()) {
  const said: string[] = [], shown: ToStage[] = [], saves: Progress[] = [], kept: string[] = [];
  const sound = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { said.push([k, ...a.filter((x) => x !== undefined && x !== null)].join(' ')); } }) as unknown as Feel;
  let now = 10_000, end = Infinity, frame = now;
  const play = new Play({ stage: (m) => { shown.push(m); if (m.k === 'replay') end = now + 3000; }, sound, height: () => null, save: (p) => { saves.push(p); }, draw() {}, onRep: () => kept.push('rep'), onJump: () => kept.push('jump') });
  play.open(progress, lessons);
  const run = (ms: number, see: Case | ((t: number) => PoseFrame), until: () => boolean = () => false) => {
    for (const stop = now + ms; now < stop && !until(); now += 100) {
      for (; frame <= now; frame += 1000 / 30) {
        if (see === 'nobody') play.picture(frame);
        else if (see !== 'dark') { play.picture(frame); play.body(see === 'desk' ? atDesk(frame) : see(frame)); }
      }
      if (now >= end) { end = Infinity; play.moment('end'); }
      play.tick(now);
    }
  };
  return { play, said, shown, saves, kept, run };
}
const FAR = savedPath('jump further').lessons, HIGH = savedPath('jump higher').lessons;
const camera = (lessons: Lesson[], exercise: string) => lessons.filter((l) => l.spec.exercise === exercise && l.needs === 'camera').slice(0, 2);
const GAMES: [string, Lesson[]][] = [['broad jump', FAR.slice(0, 2)], ['high jump', HIGH.slice(0, 2)], ['push-up', camera(LESSONS, 'pushup')], ['squat', camera(LESSONS, 'squat')], ...SPORTS.map((u): [string, Lesson[]] => [u.title, u.lessons.slice(0, 2)])];

/** A good body, seen whole. */
const standing = (r = dice(3)) => { const a = new Athlete('squat', 0, KEY.stand); return (t: number): PoseFrame => ({ ...a.body(t).frame, joints: a.body(t).frame.joints.map((v) => v + r.normal() * 0.003), picture: Array.from({ length: 33 }, () => [0.9, 0.5, 0.95]).flat() }); };

const lying = (): ((t: number) => PoseFrame) => { const a = new Athlete('pushup', 0, KEY.stand); a.intoPosition(); return (t) => ({ ...a.body(Math.max(a.end, t)).frame, t, picture: standing()(t).picture }); };

describe('there is always a way on', () => {
  for (const [name, lessons] of GAMES) for (const see of ['desk', 'nobody', 'dark'] as const) it(`${name}, ${see}`, () => {
    const sport = name === 'Boxing' || name === 'Pickleball', reach: Record<string, (t: ReturnType<typeof table>) => void> = {
      lesson: () => {},
      getReady: (t) => { t.play.session.start(); t.run(4000, see); },
      playing: (t) => {
        t.play.session.start();
        t.run(6000, name === 'push-up' ? lying() : standing(), () => t.play.session.state.phase === 'playing');
        expect(t.play.session.state.phase).toBe('playing');
        t.run(300, see);
      },
      rest: (t) => { t.play.session.start(); t.play.session['advance'](t.play.session.state as Active, { ...(t.play.session.state as Active).game, phase: 'rest' }); expect(t.play.session.state.phase).toBe('rest'); },
      result: (t) => { t.play.sample(); t.run(30_000, see, () => t.play.session.state.phase === 'result' && !t.play.replay); },
    };
    for (const [phase, go] of Object.entries(reach)) for (const out of ['skip', 'next', 'sample', 'sitting'] as const) {
      const t = table(lessons), { play } = t, at = `${phase}, ${out}`;
      play.session.choose(lessons[0].id);
      go(t);
      if (phase === 'getReady' && !(sport && see === 'desk')) {
        // Push-ups need no legs in the picture: he is seen, and told to get into position.
        if (name === 'push-up' && see === 'desk') expect([play.stuck, 'message' in play.session.state && !/feet|step back/i.test(play.session.state.message ?? '')], at).toEqual([null, true]);
        else expect(play.stuck?.why, at).toBe({ desk: 'feet', nobody: 'nobody', dark: 'camera' }[see]);
        expect(play.session.state.phase, at).toBe('getReady');
        expect(t.said, at).not.toContain('ready');
      }
      play[out]();
      let s = play.session.state;
      if (out === 'skip' || out === 'next') {
        expect(s.phase === 'lesson' && s.lesson.id, at).toBe(lessons[1].id);
        expect(currentLesson(s.progress, lessons)?.id, at).toBe(lessons[1].id);
        expect([s.progress.xp, s.progress.streak], at).toEqual([0, 0]);
      } else if (out === 'sample') {
        t.run(30_000, see, () => play.session.state.phase === 'result' && !play.replay);
        s = play.session.state;
        if (s.phase !== 'result') throw new Error(`${at}: ${s.phase} ${s.message}`);
        expect([s.madeUp, s.reps.length, s.earned.stars, s.earned.xp, s.earned.streakGrew, s.nothing, s.progress.xp, s.progress.streak], at).toEqual([true, 1, 0, 0, false, null, 0, 0]);
        expect(currentLesson(s.progress, lessons)?.id, at).toBe(lessons[1].id);
        // Nothing that keeps best numbers hears about it.
        expect(t.kept, at).toEqual([]);
        if (name.endsWith('jump')) expect(s.lastJump?.madeUp && t.shown.some((m) => m.k === 'replay' && m.jump.madeUp), at).toBe(true);
        // Playing again is the whole lesson again.
        play.session.start();
        s = play.session.state;
        expect(s.phase === 'getReady' && [s.madeUp, s.lesson.spec.repsPerSet], at).toEqual([undefined, lessons[0].spec.repsPerSet]);
      } else expect([isActive(s), 'lesson' in s && s.lesson.id], at).toEqual([true, 'boxing-jab']);
    }
  }, 60_000);

  it('goes to the next lesson after the last one too, and never into nothing', () => {
    const t = table(FAR);
    for (let i = 0; i < FAR.length + 2; i++) { if (t.play.session.state.phase === 'home') t.play.session.choose(t.play.session.currentLesson!.id); t.play.next(); }
    expect(['home', 'lesson']).toContain(t.play.session.state.phase);
  });
});

describe('a player at a desk', () => {
  for (const [name, lessons] of GAMES.slice(0, 4)) for (const from of ['getReady', 'playing']) it(`${name}: moving about for 30 seconds from ${from} is no try, and clears when he stands up`, () => {
    const t = table(lessons);
    t.play.session.choose(lessons[0].id);
    t.play.session.start();
    if (from === 'playing') { t.run(6000, name === 'push-up' ? lying() : standing(), () => t.play.session.state.phase === 'playing'); expect(t.play.session.state.phase).toBe('playing'); }
    t.run(30_000, 'desk');
    const s = t.play.session.state;
    expect('reps' in s && s.reps.length).toBe(0);
    if (name === 'push-up') return expect([t.play.stuck, t.said.filter((x) => x.startsWith('rep'))]).toEqual([null, []]);
    expect(s.phase).toBe('getReady');
    expect(t.play.stuck).toMatchObject({ why: 'feet' });
    expect(t.play.stuck!.ms).toBeGreaterThan(25_000);
    expect(t.play.stuck!.picture).toHaveLength(99);
    expect(t.said.filter((x) => x.startsWith('rep'))).toEqual([]);
    t.run(200, standing());
    expect(t.play.stuck).toBeNull();
  });

  it('boxes sitting down: jab, cross and hook count without legs, side on and towards the camera', () => {
    for (const lesson of SPORTS.flatMap((u) => u.lessons).filter((l) => l.spec.exercise === 'punch')) for (const facing of [0, 90]) {
      const t = table([lesson]), h = new Hitter('punch'), stand = new Athlete('squat', 0, KEY.stand), r = dice(5), turn = (facing * Math.PI) / 180;
      const seen = (ms: number): PoseFrame => {
        const f = h.on(stand.body(ms).frame), joints = f.joints.slice();
        for (let i = 0; i < 33; i++) {
          const x = joints[i * 3], z = joints[i * 3 + 2], noise = () => r.normal() * 0.006;
          joints[i * 3] = x * Math.cos(turn) - z * Math.sin(turn) + noise(); joints[i * 3 + 1] += noise(); joints[i * 3 + 2] = x * Math.sin(turn) + z * Math.cos(turn) + noise();
        }
        // Where the legs would be there is only noise.
        for (const i of LEGS) for (let k = 0; k < 3; k++) joints[i * 3 + k] = r.normal();
        return { ...f, joints, picture: atDesk(ms, r, 0.2).picture };
      };
      t.play.session.choose(lesson.id);
      t.play.session.start();
      let was: string | null = null;
      t.run(90_000, (ms) => {
        const s = t.play.session.state, call = lesson.spec.calls;
        if (s.phase === 'playing' && call && s.message !== was) { was = s.message; let at = ms + 400; for (const p of (s.message ?? '').split(', ')) if (p === 'jab' || p === 'cross' || p === 'hook') { h.hit(at, { punch: p, beat: 420 }); at = h.end; } }
        if (s.phase === 'playing' && !call && ms > h.end) h.hit(ms);
        return seen(ms);
      }, () => t.play.session.state.phase === 'result');
      const s = t.play.session.state;
      if (s.phase !== 'result') throw new Error(`${lesson.title} ${facing}: ${s.phase}, ${'reps' in s && s.reps.length} counted, ${s.message}`);
      console.log(lesson.title, facing, `${s.reps.length} of ${h.count}`, s.earned.stars, 'stars', s.reps.map((x) => x.punch ?? '-').join(' '));
      expect(s.reps.length).toBe(lesson.spec.repsPerSet);
      expect(h.count - s.reps.length, lesson.title).toBeLessThanOrEqual(2);
      expect(s.nothing).toBeNull();
    }
  });
});
