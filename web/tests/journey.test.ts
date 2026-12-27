import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Feel } from '../src/feel';
import { savedPath } from '../src/goal';
import { currentLesson, newProgress, readProgress, statusOf, streakOn, todayOn, UNITS, type Lesson, type Progress } from '../src/learn';
import { MadeUp } from '../src/madeup';
import { Play } from '../src/play';
import { SPORTS } from '../src/sports';

/** A player who goes through the app like a person would: plays the lesson the path points to, closes the page, comes back. */
function player(lessons: Lesson[], from: Progress = newProgress()) {
  let saved = JSON.stringify(from), end = Infinity, now = 10_000;
  const sound = new Proxy({}, { get: () => () => {} }) as unknown as Feel;
  const visit = () => {
    const play = new Play({ stage: (m) => { if (m.k === 'replay') end = now + 3000; }, sound, height: () => 178, save: (p) => { saved = JSON.stringify(p); }, draw() {} });
    play.open(readProgress(saved), lessons);
    return play;
  };
  return {
    get progress() { return readProgress(saved); },
    /** Opens the page, plays this lesson to its result, and closes the page. */
    game(id: string) {
      const play = visit(), made = new MadeUp((f) => play.body(f)), { session } = play;
      session.choose(id);
      if (session.state.phase !== 'lesson') return { phase: session.state.phase, message: session.state.message, took: 0, earned: null, reps: 0 };
      session.start();
      const from = now, over = () => session.state.phase === 'result' && !play.replay;
      for (const stop = now + 400_000; now < stop && !over(); now += 20) {
        if (now >= end) { end = Infinity; play.moment('end'); }
        made.step(now, session.state, !!play.replay);
        play.tick(now);
      }
      const s = play.session.state;
      return { phase: s.phase, message: s.message, took: (now - from) / 1000, earned: s.phase === 'result' ? s.earned : null, reps: 'reps' in s ? s.reps.length : 0 };
    },
  };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 27, 14)); });
afterEach(() => { vi.useRealTimers(); });

const PATHS: [string, Lesson[]][] = [
  ...['jump further', 'jump higher', '20 push-ups', 'stronger squats', 'land softer'].map((g): [string, Lesson[]] => [g, savedPath(g, '', 'test').lessons]),
  ['the built-in units', UNITS.flatMap((u) => u.lessons)],
  ...SPORTS.map((u): [string, Lesson[]] => [u.title, u.lessons]),
];
describe('a whole path, one lesson after the other, with the page closed in between', () => {
  for (const [name, lessons] of PATHS) it(name, () => {
    const p = player(lessons), log: string[] = [];
    for (let i = 0; i < lessons.length * 3; i++) {
      const next = currentLesson(p.progress, lessons);
      if (!next) break;
      const g = p.game(next.id);
      log.push(`${next.title}: ${g.phase}, ${g.reps} reps, ${Math.round(g.took)} s, ${g.earned?.stars} stars, +${g.earned?.xp} XP${g.message ? `, ${g.message}` : ''}`);
      expect(g.phase, log.join('\n')).toBe('result');
    }
    console.log(`${name}\n  ${log.join('\n  ')}`);
    expect(currentLesson(p.progress, lessons), log.join('\n')).toBeNull();
    expect(lessons.filter((l) => !l.optional).every((l) => statusOf(p.progress, l.id, lessons) === 'done')).toBe(true);
    expect(streakOn(p.progress, new Date())).toEqual({ days: 1, doneToday: true });
    expect(todayOn(p.progress, new Date()).reached).toBe(true);
  });
});
