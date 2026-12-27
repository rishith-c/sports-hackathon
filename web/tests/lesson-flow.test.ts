import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { Game, Session } from '../src/app';
import { FAKE_REPS } from '../src/fixtures';
import { lessonById } from '../src/learn';
import type { PoseFrame } from '../src/types';
import { dice } from './flow-noise';
import { filmed, set } from './front-body';
import { webFilm } from './web-camera';

function run(id: string, count: number, frames: PoseFrame[]) {
  const source = lessonById(id)!;
  const lesson = { ...source, spec: { ...source.spec, repsPerSet: count } };
  const session = new Session({ lessons: [lesson], save: () => true });
  const cues: (string | null)[] = [];
  session.subscribe(s => {
    if ('reps' in s && s.reps.length > cues.length) cues.push(s.game.cue);
  });
  session.choose(id);
  session.start();
  for (const f of frames) {
    session.frame(f);
    session.tick(f.t);
  }
  return { state: session.state, cues };
}

const side = (a: Athlete) => webFilm(a, a.end, { fps: 30, jitter: 0.005, drop: 0.02, strict: true }, dice(24));

describe('feedback from observed attempts in a lesson', () => {
  it('counts a shallow squat, cues depth and completes the set when the player corrects it', () => {
    const player = new Athlete('squat', 0, KEY.stand).intoPosition().to(null, 1600)
      .rep({ low: 150 }).rep({ low: 90 }).to(null, 800);
    const { state, cues } = run('squat-depth', 2, side(player));
    expect(cues).toEqual(['Sit deeper', null]);
    expect(state).toMatchObject({
      phase: 'result', game: { rep: 2, streak: 1, score: 100 }, earned: { quality: 0.5 },
    });
  });

  it('does not score a small knee wobble or fill in absent AirPods measurements', () => {
    const player = new Athlete('squat', 0, KEY.stand).intoPosition().to(null, 1600)
      .rep({ low: 165 }).rep({ low: 90 }).to(null, 800);
    const { state, cues } = run('squat-steady', 1, side(player));
    expect(cues).toEqual(['Form not seen.']);
    expect(state).toMatchObject({
      phase: 'result', game: { score: 0 }, reps: [{ headTilt: null, shake: null }], earned: { measured: false, xp: 0 },
    });
    if (state.phase === 'result') expect(state.reps[0].lowAngle).toBeLessThan(105);
  });

  it('keeps clean push-ups in the streak when only the optional speed bonus is missed', () => {
    const game = new Game(lessonById('pushup-all')!.spec);
    const quick = { ...FAKE_REPS[0], flaw: null, downMs: 620, lineOff: 24, lowAngle: 101 };
    expect(game.onRep(quick)).toMatchObject({ score: 80, cue: null, streak: 1 });
    expect(game.onRep({ ...quick, lineOff: 35 })).toMatchObject({ score: 80, cue: 'Keep your hips level', streak: 0 });
  });

  it('scores a clean push-up from the front even when the elbow angle is unavailable', () => {
    const { at, ms } = set([{ depth: 0.5 }, {}], 2200);
    const { state, cues } = run('pushup-depth', 2, filmed(at, ms).flatMap(({ f }) => f ? [f] : []));
    expect(cues).toEqual(['Half way down', null]);
    expect(state).toMatchObject({
      phase: 'result', game: { rep: 2, score: 100 }, earned: { quality: 0.5 },
      reps: [{ lowAngle: null }, { lowAngle: null }],
    });
  });

  it('does not award a perfect score for a shallow side-on push-up with level hips', () => {
    const player = new Athlete('pushup', 0, KEY.stand).intoPosition().to(null, 1600)
      .rep({ low: 140 }).to(null, 800);
    const { state, cues } = run('pushup-line', 1, side(player));
    expect(cues[0]).toMatch(/way down/);
    expect(state).toMatchObject({ phase: 'result', game: { rep: 1, score: 0 }, earned: { quality: 0 } });
  });
});

it('opens a ten-rep push-up set and counts attempts separately from form', async () => {
  const session = new Session({ save: () => true });
  await session.goal('10 push-ups');
  const s = session.state;
  if (s.phase !== 'lesson') throw Error('Missing push-up lesson');
  expect(s.lesson.spec).toMatchObject({ exercise: 'pushup', sets: 1, repsPerSet: 10 });
  const game = new Game(s.lesson.spec);
  for (let i = 1; i <= 10; i++) {
    const state = game.onRep({ ...FAKE_REPS[0], n: i, lowAngle: i <= 3 ? 148 : 75, lineOff: 1, downMs: 1200, upMs: 900, flaw: i <= 3 ? 'Go lower' : null });
    expect(state.rep).toBe(i);
    expect(state.phase).toBe(i === 10 ? 'done' : 'playing');
    expect(!!state.cue).toBe(i <= 3);
  }
  expect(game.state.streak).toBe(7);
});
