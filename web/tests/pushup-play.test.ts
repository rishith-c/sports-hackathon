import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { LiveCoach } from '../src/coach-live';
import type { Rep } from '../src/contract';
import type { Feel } from '../src/feel';
import { LESSONS, newProgress } from '../src/learn';
import { GET_DOWN, MOVES, NO_ARMS, NO_PLAYER, PushupCounter } from '../src/moves';
import { NO_TOP } from '../src/moves/pushup';
import { Play } from '../src/play';
import { doNow, gameView } from '../src/ui/game';
import { nextStep, resultView } from '../src/ui/result';
import type { PoseFrame } from '../src/types';
import { dice } from './flow-noise';
import { filmed, set, type One } from './front-body';
import { webFilm } from './web-camera';

const PUSHUPS = LESSONS.filter((l) => l.spec.exercise === 'pushup' && l.needs === 'camera');

/** A whole lesson in the page's own order: tracked picture, coach, game. Nobody real: a made-up body. */
function lesson(pictures: { t: number; f: PoseFrame | null }[], at = 0) {
  const said: string[] = [], reps: Rep[] = [], shown: string[] = [];
  const sound = new Proxy({}, { get: () => () => {} }) as unknown as Feel;
  const coach = new LiveCoach((l) => { if (l.text) said.push(l.text); });
  const play = new Play({ stage() {}, sound, height: () => null, save() {}, draw() {}, onRep: (r) => { reps.push(r); coach.rep(r); } });
  play.open(newProgress(), [PUSHUPS[at]]);
  play.session.choose(PUSHUPS[at].id);
  play.session.start();
  const s0 = play.session.state;
  if ('lesson' in s0) coach.begin({ exercise: 'pushup', rules: s0.lesson.spec.rules, move: s0.move ?? undefined, repsPerSet: s0.lesson.spec.repsPerSet });
  for (const { t, f } of pictures) {
    const s = play.session.state;
    coach.phase(s.phase === 'getReady' ? 'framing' : s.phase === 'rest' ? 'rest' : s.phase === 'result' ? 'done' : 'ready');
    play.picture(t);
    if (f) { coach.frame(f, t); play.body(f); }
    play.tick(t);
    const now = play.session.state;
    if ('message' in now && now.message) shown.push(now.message);
    if (play.stuck) shown.push(doNow({ why: play.stuck.why }));
  }
  return { play, reps, said, shown, state: play.session.state };
}
const front = (reps: One[], scene = {}) => { const { at, ms } = set(reps, 2500); return filmed(at, ms, scene); };
const times = (n: number, one: One = {}) => Array.from({ length: n }, () => one);
type Film = { t: number; f: PoseFrame | null }[];
/** One film after the other, as if the camera never stopped. */
const after = (...films: Film[]): Film => { let from = 0; return films.flatMap((film) => { const at = from; from += film[film.length - 1].t + 1000 / 30; return film.map(({ t, f }) => ({ t: t + at, f: f && { ...f, t: t + at } })); }); };
/** What stands big on the game screen, put together as the page does it. */
const screen = (play: Play, showing = false) => {
  const s = play.session.state;
  if (!('game' in s)) throw new Error(s.phase);
  // When it lasts, the page's help line takes the place of the caption.
  if (play.stuck) return { text: `${doNow({ why: play.stuck.why })}.`, detail: '', number: '', unit: '' };
  return gameView(s.phase === 'getReady' && s.message ? { ...s.lesson.spec, why: s.message } : s.lesson.spec, s.game, s.reps, true, showing);
};

describe('push-ups right in front of the laptop, through the whole game', () => {
  for (const [at, l] of PUSHUPS.entries()) it(`${l.id}: every repetition counts and is said aloud, and nobody is asked for feet`, () => {
    const n = l.spec.repsPerSet, r = lesson(front(times(n)), at);
    expect(r.reps).toHaveLength(n);
    expect(r.reps.map((x) => x.flaw)).toEqual(times(n).map(() => null));
    expect(r.said.map((w) => parseInt(w)).filter((x) => x)).toEqual(r.reps.map((_, i) => i + 1));
    expect([...r.shown, ...r.said].filter((w) => /feet|step back|side on|whole body/i.test(w))).toEqual([]);
  });

  it('counts sloppy ones at once and says why they were not clean', () => {
    const r = lesson(front([{}, { depth: 0.5 }, {}, { top: 0.4 }, {}, { depth: 0.4 }]));
    // The lesson has five: the sixth is no longer part of it.
    expect(r.reps.map((x) => x.flaw)).toEqual([null, 'Half way down', null, expect.stringMatching(/straight/), null]);
    expect(r.said.filter((w) => /^\d/.test(w))).toEqual(['1', expect.stringMatching(/^2\. (Lower|A little lower|Down a bit more)$/), '3', expect.stringMatching(/^4\. (Arms straight at the top|All the way up)$/), '5']);
    expect(r.state.phase).toBe('result');
  });
});

describe('a lesson with two sets, from the front', () => {
  const RESTS: [string, () => Film][] = [
    ['stays on the hands', () => front([{ depth: 0, rest: 21000 }])],
    ['goes on with push-ups', () => front([{}, {}, { rest: 16000 }])],
    ['leaves the picture', () => Array.from({ length: 30 * 23 }, (_, i) => ({ t: (i * 1000) / 30, f: null }))],
  ];
  for (const [at, l] of PUSHUPS.entries()) if (l.spec.sets > 1) for (const [name, rest] of RESTS) it(`${l.id}, ${name} in the rest: both sets count, the rest does not`, () => {
    const n = l.spec.repsPerSet, one = front(times(n)), pause = rest(), r = lesson(after(one, pause, front(times(n))), at);
    const from = one[one.length - 1].t, to = from + l.spec.restSeconds * 1000 - 1500;
    expect(r.reps.filter((x) => x.end > from && x.end < to), 'in the rest').toEqual([]);
    expect([r.reps.length, r.state.phase]).toEqual([n * l.spec.sets, 'result']);
    expect(r.said.map((w) => parseInt(w)).filter((x) => x)).toEqual([...Array(l.spec.sets)].flatMap(() => times(n).map((_, i) => i + 1)));
    expect([...r.shown, ...r.said].filter((w) => /feet|step back|side on|whole body/i.test(w))).toEqual([]);
  });
});

describe('what stands on the screen', () => {
  const BANNED = /feet|step back|side on|sideways|whole body|hands, step/i;
  const still = (scene = {}, ms = 700) => filmed(() => ({ left: 0, right: 0 }), ms, scene);
  for (const [name, film, says] of [
    ['nobody is there', () => times(20).map((_, i) => ({ t: i * 33, f: null })), NO_PLAYER],
    ['sitting at the laptop', () => still({ sitting: true, far: 0.6 }), GET_DOWN],
    ['on the way down', () => still({ far: 0.5, tilt: 0 }), GET_DOWN],
    ['the elbows stay under the picture', () => still({ far: 0.5, tilt: 35 }, 5500), NO_ARMS],
    ['the shoulders stay over the picture', () => still({ far: 0.5, tilt: 0 }, 5500), NO_TOP],
    ['on the hands', () => still({}), 'Hold this position for one second.'],
  ] as [string, () => Film, string][]) it(`before the start, ${name}: says exactly that, big`, () => {
    const r = lesson(film()), v = screen(r.play);
    expect(r.state.phase).toBe('getReady');
    // While the camera picture is big only `text` is shown, so nothing may hide in `detail`.
    expect([v.text, v.detail]).toEqual([says, '']);
  });

  it('gives the reason after a repetition that was not clean, and never asks for feet', () => {
    const seen = new Set<string>();
    for (const [one, reason] of [[{ depth: 0.5 }, /way down/i], [{ top: 0.4 }, /straight/i], [{ left: 1, right: 0.35 }, /arm did the work/i], [{}, /^Nice rep!$/]] as [One, RegExp][]) {
      const r = lesson(front([one, one])), v = screen(r.play, true);
      expect(r.reps).toHaveLength(2);
      expect(v.text).toMatch(reason);
      expect([v.number, v.unit]).toEqual(['2', 'of 5']);
      seen.add(`${v.text} ${v.detail}`);
    }
    expect([...seen].filter((w) => BANNED.test(w))).toEqual([]);
  });
});

describe('the page after a set', () => {
  // The longer lessons rest first.
  for (const [at, l] of PUSHUPS.entries()) if (l.spec.sets === 1) for (const [name, one] of [['clean', {}], ['half way down', { depth: 0.5 }], ['arms never straight', { top: 0.4 }]] as [string, One][]) it(`${l.id}, ${name}: shows how many were done and how many were clean`, () => {
    const n = l.spec.repsPerSet, r = lesson(front(times(n, one)), at), s = r.state;
    if (s.phase !== 'result') throw new Error(`${s.phase}, ${r.reps.length} of ${n}`);
    const v = resultView(s.lesson.spec, s.game, s.reps, s.earned);
    expect(v.big.value).toBe(String(n));
    expect(v.big.unit).toMatch(name === 'clean' ? /^done, [0-9]+ clean$/ : /^done, 0 clean$/);
    expect(nextStep(l.title, v, null).title).toBeTruthy();
  });
});

describe('push-ups from the side', () => {
  const film = (build: (a: Athlete) => void, seed = 5) => { const a = new Athlete('pushup', 0, KEY.stand).intoPosition().to(null, 1500); build(a); a.to(null, 1200); return webFilm(a, a.end, { fps: 30, jitter: 0.02, drop: 0.03, strict: true }, dice(seed)); };
  const count = (frames: PoseFrame[]) => { const c = new PushupCounter(MOVES.pushup), out: Rep[] = []; for (const f of frames) { const r = c.push(f); if (r) out.push(r); } return out; };
  const flaws = (r: Rep[]) => r.map((x) => x.flaw);
  // Many made-up films: slow on a busy computer.
  it('counts good, shallow, fast and slow ones', { timeout: 60000 }, () => {
    for (let seed = 1; seed <= 5; seed++) {
      expect(count(film((a) => { a.rep().rep().rep().rep(); }, seed)), 'good').toHaveLength(4);
      const shallow = count(film((a) => { a.rep().rep({ low: 125 }).rep({ low: 135 }).rep(); }, seed));
      expect(shallow, 'shallow').toHaveLength(4);
      expect(flaws(shallow)[2], 'shallow').toMatch(/way down/);
      // The lesson's own rule finds the other one.
      expect(shallow.map((x) => x.lowAngle! > 105 || !!x.flaw), 'shallow').toEqual([false, true, true, false]);
      expect(count(film((a) => { a.rep({ downMs: 400, upMs: 350 }).rep({ downMs: 400, upMs: 350 }).rep({ downMs: 400, upMs: 350 }); }, seed)), 'fast').toHaveLength(3);
      expect(count(film((a) => { a.rep({ line: 30 }).rep({ line: 30 }); }, seed)), 'sagging').toHaveLength(2);
      expect(count(film((a) => { a.to(null, 6000); }, seed)), 'getting down and holding still').toEqual([]);
    }
  });
});
