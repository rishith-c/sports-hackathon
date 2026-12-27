import { describe, expect, it } from 'vitest';
import type { Feel } from '../src/feel';
import { type PathLesson, savedPath } from '../src/goal';
import { newProgress } from '../src/learn';
import { MadeUp } from '../src/madeup';
import { Play } from '../src/play';

/** Every kind of lesson that a plan can hold, played to the end by the made-up player through the whole page logic. Otherwise somebody waits for ever. */
const GOALS = ['throw a faster cross without dropping my guard', 'survive three rounds', 'a sharper left hook', 'win more pickleball games', 'better handles in basketball', 'basketball', 'learn a spinning back kick', 'running', 'dance', 'tennis serve', 'throw further', 'lose weight', 'swim faster', 'stronger legs', 'volleyball', 'soccer'];
const all = new Map<string, PathLesson>();
for (const goal of GOALS) for (const l of savedPath(goal).lessons) { const key = `${l.skill}, ${l.spec.sets} x ${l.spec.repsPerSet}, ${l.spec.rules.map((r) => r.value).join(' ')}`; if (!all.has(key)) all.set(key, l); }

function play(lesson: PathLesson) {
  const sound = new Proxy({}, { get: () => () => {} }) as unknown as Feel, page = new Play({ stage: (m) => { if (m.k === 'replay') end = now + 3000; }, sound, height: () => 178, save: () => true, draw() {} }), player = new MadeUp((f) => page.body(f));
  let now = 10_000, end = Infinity;
  page.open(newProgress(), [lesson]);
  page.session.choose(lesson.id);
  page.session.start();
  for (const stop = now + 480_000; now < stop && (page.session.state.phase !== 'result' || page.replay); now += 20) {
    if (now >= end) { end = Infinity; page.moment('end'); }
    player.step(now, page.session.state, !!page.replay);
    page.tick(now);
  }
  return page.session.state;
}

describe('a lesson of a plan, in practice', () => {
  it.each([...all])('%s', { timeout: 60_000 }, (_key, lesson) => {
    const s = play(lesson);
    expect([lesson.title, s.phase]).toEqual([lesson.title, 'result']);
    if (s.phase !== 'result') return;
    expect([lesson.title, s.reps.length, s.earned.measured, s.earned.stars > 0]).toEqual([lesson.title, lesson.tries, true, true]);
  });
});
