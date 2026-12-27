import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game, Session, type SessionOptions, type SessionState } from '../src/app';
import type { GameSpec, HeadSample, JumpClip } from '../src/contract';
import { BROAD_GAME, FAKE_JUMPS, FAKE_REPS, HIGH_GAME, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { lessonById, newProgress, type Lesson } from '../src/learn';
import { HOLD_PIECE, MOVES } from '../src/moves';
import { sampleMove } from '../src/screens/sample';

const line = lessonById('pushup-line')!, depth = lessonById('pushup-depth')!;
const today = () => new Date(2026, 11, 27, 15);
function app(opts: Partial<SessionOptions> = {}) {
  return new Session({ lessons: [line, depth], today, save: () => true, ...opts });
}

// The same made-up poses as the preview. No camera, stage, page or storage.
const frame = (t: number, position: 'pushup' | 'squat' = 'pushup', motion = 0) =>
  ({ ...sampleMove(position, motion), t });
function ready(s: Session, start = 0, position: 'pushup' | 'squat' = 'pushup') {
  for (let t = start; t <= start + 1000; t += 50) s.frame(frame(t, position));
}
function pushups(s: Session, from: number, count: number, head = false) {
  for (let t = from; t <= from + count * 2600 + 500; t += 40) {
    if (head) s.head(reading(t));
    s.frame(frame(t, 'pushup', Math.min(t - from, count * 2600)));
    s.tick(t);
  }
}
const reading = (t: number): HeadSample => ({ t, pitch: t / 1000, roll: 2, up: 0, side: .035, turn: 1 });
function clip(start: number, exercise: JumpClip['exercise'] = 'highjump'): JumpClip {
  return {
    exercise, video: null, heightError: 2,
    takeoff: start + 880, top: start + 1158, land: start + 1437,
    rep: { ...FAKE_JUMPS[0], start, bottom: start + 620, end: start + 1900 },
    frames: Array.from({ length: 49 }, (_, i) => ({ ...sampleMove(exercise, i * 40), t: start + i * 40 })),
  };
}
const jumpLesson = (spec: GameSpec = HIGH_GAME): Lesson => ({
  ...line, id: 'test-jump', spec: { ...spec, sets: 1, repsPerSet: 1 },
});
function startJump(options: Partial<SessionOptions> = {}) {
  const lesson = jumpLesson();
  const s = app({ lessons: [lesson], ...options });
  s.choose(lesson.id);
  s.start();
  ready(s, 0, 'squat');
  return s;
}

afterEach(() => { vi.useRealTimers(); });

describe('scoring and rest', () => {
  it('skips unseen rules including missing optional metrics, keeps streaks and honors inclusive thresholds', () => {
    const game = new Game(PUSHUP_GAME);
    expect(game.onRep({ ...FAKE_REPS[0], lowAngle: 95, lineOff: 15, downMs: 900 })).toMatchObject({ score: 100, streak: 1, form: 1 });
    expect(game.onRep({ ...FAKE_REPS[4], downMs: null })).toMatchObject({ score: 100, streak: 1 });
    expect(game.onRep(FAKE_REPS[4])).toMatchObject({ score: 120, streak: 2, form: 1 });
    expect(game.onRep(FAKE_REPS[1])).toMatchObject({ score: 170, streak: 0, cue: 'Go lower', form: 2 / 3 });
    const jump = new Game(BROAD_GAME);
    expect(jump.onRep(FAKE_REPS[0])).toMatchObject({ score: 0, streak: 0 });
  });

  it('advances only on tick after the full rest, and does not score after done', () => {
    const game = new Game({ ...PUSHUP_GAME, repsPerSet: 1 });
    const first = FAKE_REPS[0];
    expect(game.onRep(first).phase).toBe('rest');
    expect(game.onRep(FAKE_REPS[1]).score).toBe(100);
    expect(game.tick(first.end + 29999).phase).toBe('rest');
    expect(game.tick(first.end + 30000)).toMatchObject({ phase: 'playing', rep: 0, set: 2, last: null });
    expect(game.onRep(FAKE_REPS[1])).toMatchObject({ phase: 'done', score: 150 });
    expect(game.onRep(FAKE_REPS[0]).score).toBe(150);
  });
});

describe('from the path to a saved result', () => {
  it('blocks locked lessons, starts once, counts an actual five-rep trace and awards the next lesson once', () => {
    const save = vi.fn(() => true), makeGame = vi.fn((spec: GameSpec) => new Game(spec));
    const s = app({ save, makeGame });
    const history: SessionState[] = [];
    const unsubscribe = s.subscribe(state => history.push(state));
    expect(history[0].phase).toBe('home');
    s.choose(depth.id);
    expect(s.state).toMatchObject({ phase: 'home', message: expect.stringMatching(/previous/) });
    s.choose(line.id);
    s.start();
    s.start();
    expect(makeGame).toHaveBeenCalledOnce();
    ready(s);
    expect(s.state.phase).toBe('playing');
    pushups(s, 1100, 5);
    expect(s.state).toMatchObject({ phase: 'result', earned: { stars: 3, unlocked: depth.id }, game: { score: 500 } });
    if (s.state.phase !== 'result') throw Error('Expected result');
    expect(s.state.reps).toHaveLength(5);
    expect(s.state.reps[0]).toMatchObject({ seenBy: 'camera', shake: null, headTilt: null });
    expect(s.currentLesson?.id).toBe(depth.id);
    s.tick(20000);
    s.stop();
    s.frame(frame(20001));
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(s.state.progress);
    expect(history.find(state => state.phase === 'playing')).toMatchObject({ game: { rep: 0 }, reps: [] });
    unsubscribe();
    const before = history.length;
    s.back();
    s.choose(depth.id);
    expect(history).toHaveLength(before);
    expect(s.state.phase).toBe('lesson');
  });

  it('plank time uses observed five-second pieces and credits the own goal', async () => {
    const s = app();
    await s.goal('hold my plank');
    expect(s.state).toMatchObject({ phase: 'lesson', move: { name: 'Plank' }, source: 'goal' });
    s.start();
    ready(s);
    for (let t = 1050; t <= 1000 + 3 * HOLD_PIECE + 300; t += 50) s.frame(frame(t));
    expect(s.state).toMatchObject({ phase: 'result', earned: { quality: 1, unlocked: null }, game: { rep: 3 } });
    expect(s.state.progress.lessons['own-goal'].stars).toBe(3);
  });

  it('uses a supplied lesson’s move for posture and counting and unlocks only its own path', () => {
    const spec = { ...SQUAT_GAME, move: MOVES.plank, sets: 1, repsPerSet: 1, rules: line.spec.rules };
    const lesson = { ...line, id: 'my-plank', spec }, next = { ...depth, id: 'my-next' };
    const s = app({ lessons: [lesson, next] });
    s.choose(lesson.id); s.start();
    ready(s, 0, 'squat');
    expect(s.state.phase).toBe('getReady');
    ready(s, 1100);
    for (let t = 2150; t <= 7400; t += 50) s.frame(frame(t));
    expect(s.state).toMatchObject({ phase: 'result', earned: { unlocked: next.id }, move: MOVES.plank });
    expect(s.currentLesson).toBe(next);
  });

  it('combines only head samples spanning a rep and forgets partial sensor history after interruption', () => {
    const s = app();
    s.choose(line.id); s.start(); ready(s);
    s.head(reading(1000)); s.head(reading(1000));
    pushups(s, 1100, 1);
    s.cameraLost();
    ready(s, 4300);
    pushups(s, 5400, 1, true);
    if (s.state.phase !== 'playing') throw Error('Expected play');
    expect(s.state.reps).toHaveLength(2);
    expect(s.state.reps[0].shake).toBeNull();
    expect(s.state.reps[1].shake).toBeCloseTo(.035);
    expect(s.state.reps[1].headTilt).toBeGreaterThan(1);
    expect(s.state.reps[1]).toMatchObject({ seenBy: 'both', n: 2 });
  });

  it('gates each new set, never counts rest frames, and preserves the first set', () => {
    const single = { ...line, spec: { ...line.spec, sets: 2, repsPerSet: 1, restSeconds: 2 } };
    const s = app({ lessons: [single] });
    s.choose(line.id); s.start(); ready(s); pushups(s, 1100, 1);
    expect(s.state).toMatchObject({ phase: 'rest', game: { set: 1, rep: 1 } });
    s.frame(frame(4500)); s.tick(6500);
    expect(s.state).toMatchObject({ phase: 'getReady', game: { phase: 'ready', set: 2, rep: 0 } });
    ready(s, 6600); pushups(s, 7700, 1);
    expect(s.state).toMatchObject({ phase: 'result', game: { set: 2, score: 200 }, reps: [{ n: 1 }, { n: 2 }] });
  });
});

describe('safe interruptions', () => {
  it('requires a continuous second of correct, visible posture on actual frames', () => {
    const s = app();
    s.choose(line.id); s.start();
    s.frame(null);
    expect(s.state.message).toMatch(/view/);
    s.frame(frame(50), { tooClose: true });
    expect(s.state.message).toMatch(/Step back/);
    s.frame(frame(100, 'squat'));
    expect(s.state.message).toMatch(/facing the floor/);
    s.frame(frame(150)); s.frame(frame(1150)); s.tick(1700);
    expect(s.state.phase).toBe('getReady');
    s.frame(frame(1750), { confidence: .1 });
    expect(s.state.message).toMatch(/view/);
    ready(s, 1800);
    expect(s.state.phase).toBe('playing');
  });

  it('drops a half rep across a pause, lost body, lost camera and a clock gap', () => {
    const s = app();
    s.choose(line.id); s.start(); ready(s);
    for (let t = 1050; t <= 2350; t += 50) s.frame(frame(t, 'pushup', t - 1050));
    s.pause();
    ready(s, 2400);
    expect(s.state).toMatchObject({ paused: true, phase: 'getReady' });
    s.resume(); ready(s, 3500);
    s.frame(null);
    expect(s.state.phase).toBe('getReady');
    ready(s, 4700);
    s.cameraLost();
    expect(s.state.message).toMatch(/Camera/);
    ready(s, 5900);
    s.tick(7600);
    expect(s.state.phase).toBe('getReady');
    ready(s, 7900);
    s.frame(frame(8500));
    expect(s.state).toMatchObject({ phase: 'playing', reps: [] });
    pushups(s, 9000, 1);
    expect(s.state).toMatchObject({ game: { rep: 1 } });
  });

  it('does not credit time spent out of view or settle a stopped game', async () => {
    const save = vi.fn();
    const s = app({ save });
    await s.goal('plank'); s.start(); ready(s);
    for (let t = 1050; t <= 5900; t += 50) s.frame(frame(t));
    s.frame(frame(12000));
    expect(s.state).toMatchObject({ phase: 'getReady', heldMs: 0, reps: [] });
    ready(s, 12100);
    for (let t = 13150; t <= 14100; t += 50) s.frame(frame(t));
    expect(s.state).toMatchObject({ phase: 'playing', game: { rep: 0 } });
    s.stop(); s.tick(40000); s.frame(frame(40001));
    expect(s.state.phase).toBe('lesson');
    s.back();
    expect(s.state.progress).toEqual(newProgress());
    expect(save).not.toHaveBeenCalled();
  });
});

describe('jump clips', () => {
  it('accepts a filmed jump once, never a pending, stale, wrong, empty or out-of-order clip', () => {
    const save = vi.fn(() => true);
    const s = startJump({ save });
    const jump = clip(1200);
    s.jump(clip(0));
    s.jump(clip(1200, 'broadjump'));
    s.jump({ ...jump, frames: [] });
    s.jump({ ...jump, frames: jump.frames.slice(0, 15) });
    s.jump({ ...jump, frames: [jump.frames[0], jump.frames[48]] });
    s.jump({ ...jump, land: jump.takeoff });
    expect(s.state).toMatchObject({ phase: 'playing', reps: [] });
    s.pause();
    s.jump(jump);
    s.resume();
    ready(s, 3400, 'squat');
    s.jump(jump);
    expect(s.state).toMatchObject({ phase: 'playing', reps: [] });
    const fresh = clip(4600);
    s.jump(fresh);
    s.jump(fresh);
    expect(s.state).toMatchObject({ phase: 'result', game: { score: 100 }, lastJump: fresh, earned: { stars: 3 } });
    expect(save).toHaveBeenCalledOnce();
  });

  it('routes a broad jump and keeps missing metrics null across a full rest and two sets', async () => {
    const s = app();
    await s.goal('add 10 cm to my broad jump');
    expect(s.state).toMatchObject({ phase: 'lesson', move: null, saved: true,
      lesson: { spec: { exercise: 'broadjump', goal: 'add 10 cm to my broad jump' } } });
    s.start(); ready(s, 0, 'squat');
    const first = clip(1200, 'broadjump');
    first.rep.armSwing = null;
    s.jump(first); s.jump(first);
    s.jump({ ...first, rep: { ...first.rep, end: first.rep.end + 20 } });
    s.tick(first.rep.end + 100);
    expect(s.state).toMatchObject({ game: { rep: 1, score: 70 }, reps: [{ distanceCm: null, armSwing: null }] });
    s.jump(clip(3500, 'broadjump')); s.jump(clip(6000, 'broadjump'));
    s.jump(clip(9000, 'broadjump'));
    expect(s.state).toMatchObject({ phase: 'rest', game: { rep: 3 } });
    s.tick(53000); ready(s, 53100, 'squat');
    for (let i = 0; i < 3; i++) s.jump(clip(55000 + i * 3000, 'broadjump'));
    expect(s.state).toMatchObject({ phase: 'result', game: { score: 570 }, earned: { quality: 1, unlocked: null } });
  });

  it('awards nothing when none of the game metrics was observed', () => {
    const save = vi.fn();
    const s = startJump({ save });
    const jump = clip(1200);
    jump.rep.lowAngle = null;
    jump.rep.extendAngle = NaN;
    jump.rep.landAngle = null;
    s.jump(jump);
    expect(s.state).toMatchObject({ phase: 'result', game: { score: 0 }, earned: { measured: false, xp: 0 } });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('goal routing and planning', () => {
  it('returns an explanation with a playable alternative for an unsupported measurement', async () => {
    const planGame = vi.fn();
    const s = app({ planGame });
    await s.goal('work on grip strength');
    expect(s.state).toMatchObject({ phase: 'home', message: expect.stringMatching(/grip/), closest: 'deadhang' });
    await s.goal('deadhang');
    expect(s.state).toMatchObject({ phase: 'lesson', move: { name: 'Dead hang' } });
    expect(planGame).not.toHaveBeenCalled();
  });

  it('calls the planner for an unknown goal and runs the returned game with the injected engine', async () => {
    const spec = { ...SQUAT_GAME, sets: 1, repsPerSet: 1 };
    const planGame = vi.fn(async () => ({ spec, saved: false }));
    const makeGame = vi.fn((game: GameSpec) => new Game(game));
    const s = app({ planGame, makeGame });
    const pending = s.goal('  build leg strength  ');
    expect(s.state).toMatchObject({ busy: true });
    await pending;
    expect(planGame).toHaveBeenCalledWith('build leg strength');
    expect(s.state).toMatchObject({ phase: 'lesson', saved: false, move: MOVES.squat });
    s.start(); ready(s, 0, 'squat');
    for (let t = 1100; t <= 4200; t += 40) s.frame(frame(t, 'squat', Math.min(t - 1100, 2600)));
    expect(makeGame).toHaveBeenCalledWith(spec);
    expect(s.state).toMatchObject({ phase: 'result', earned: { measured: true } });
  });

  it('accepts a checked custom movement, or reports the planner’s reason it cannot be measured', async () => {
    const planGame = vi.fn().mockResolvedValueOnce({ canMeasure: true, move: { ...MOVES.plank, name: 'Core hold' }, why: '' })
      .mockResolvedValueOnce({ canMeasure: false, move: null, why: 'The camera cannot see that.' });
    const s = app({ planGame });
    await s.goal('stay really still');
    expect(s.state).toMatchObject({ move: { name: 'Core hold', kind: 'hold' }, saved: false });
    s.back();
    await s.goal('train my eyesight');
    expect(s.state).toMatchObject({ phase: 'home', busy: false, message: 'The camera cannot see that.' });
  });

  it.each([
    async () => { throw Error('offline'); },
    async () => ({ spec: {}, saved: false }),
    async () => ({ spec: { ...HIGH_GAME, sets: 3000 }, saved: false }),
    async () => ({ spec: PUSHUP_GAME, saved: true }),
  ])('marks the saved fallback when planning fails or returns unusable data', async planGame => {
    const s = app({ planGame });
    await s.goal('build leg strength');
    expect(s.state).toMatchObject({ phase: 'lesson', message: 'Saved game', saved: true, lesson: { spec: PUSHUP_GAME } });
  });

  it('times out after 15 seconds and ignores late success', async () => {
    vi.useFakeTimers();
    let resolve!: (reply: unknown) => void;
    const s = app({ planGame: () => new Promise(r => { resolve = r; }) });
    const pending = s.goal('build leg strength');
    await vi.advanceTimersByTimeAsync(15000);
    await pending;
    expect(s.state).toMatchObject({ phase: 'lesson', saved: true });
    resolve({ spec: HIGH_GAME, saved: false });
    await Promise.resolve();
    expect(s.state).toMatchObject({ lesson: { spec: PUSHUP_GAME }, saved: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('back, a newer goal and a lesson selection cancel pending plans without stale changes', async () => {
    const s = app({ planGame: () => new Promise(() => {}) });
    const first = s.goal('build leg strength');
    s.back();
    await first;
    expect(s.state).toMatchObject({ phase: 'home', busy: false });
    const second = s.goal('build leg strength');
    await s.goal('jump higher');
    await second;
    expect(s.state).toMatchObject({ lesson: { spec: { ...HIGH_GAME, goal: 'jump higher' } } });
    s.back();
    const third = s.goal('build leg strength');
    s.choose(line.id);
    await third;
    expect(s.state).toMatchObject({ source: 'lesson', lesson: line });
  });
});

describe('saving', () => {
  it('finishes a replay immediately but writes progress in order even when the first save is slow', async () => {
    let resolve!: (ok: boolean) => void;
    const save = vi.fn().mockImplementationOnce(() => new Promise<boolean>(r => { resolve = r; }))
      .mockReturnValueOnce(true);
    const s = startJump({ save });
    s.jump(clip(1200));
    s.start(); ready(s, 4000, 'squat'); s.jump(clip(5200));
    expect(s.state).toMatchObject({ phase: 'result', progress: { lessons: { 'test-jump': { times: 2 } } } });
    expect(save).toHaveBeenCalledOnce();
    resolve(false);
    await Promise.resolve(); await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(s.state.progress);
    expect(s.state).toMatchObject({ phase: 'result', saveError: null });
  });

  it.each([
    () => false,
    () => { throw Error('full'); },
    async () => { throw Error('storage unavailable'); },
  ])('keeps the result and new progress after a save failure', async save => {
    const s = startJump({ save });
    s.jump(clip(1200));
    await Promise.resolve();
    expect(s.state).toMatchObject({ phase: 'result', game: { score: 100 }, earned: { stars: 3 },
      progress: { xp: 20 }, saveError: expect.stringMatching(/could not be saved/) });
    s.back();
    expect(s.state.progress.xp).toBe(20);
  });

  it('does not replace a newer session with a late save failure', async () => {
    let fail!: (ok: boolean) => void;
    const s = startJump({ save: () => new Promise<boolean>(r => { fail = r; }) });
    s.jump(clip(1200));
    s.back();
    await s.goal('plank');
    fail(false);
    await Promise.resolve();
    expect(s.state).toMatchObject({ phase: 'lesson', move: MOVES.plank, progress: { xp: 20 } });
  });
});

