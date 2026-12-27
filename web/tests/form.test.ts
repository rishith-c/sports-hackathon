import { describe, expect, it } from 'vitest';
import { move } from '../src/cloud/moves';
import { COURSES, fullCheck } from '../src/form/courses';
import { findJumps, findReps, findShots, findThrows } from '../src/form/find';
import { gradeSet, say, sayRange } from '../src/form/grade';
import { FormSession, type Camera, type FilmTools } from '../src/form/session';
import { SKILLS, skillFor, skillOf } from '../src/form/skills';
import type { FormState } from '../src/form/types';
import { END, shotFrame, SHOOTERS, START, type ShooterId } from '../src/game/shot';
import type { AirSample } from '../src/head';
import { MOVES, type Move } from '../src/moves';
import { J, sideJoints, type PoseFrame } from '../src/types';

/*
 * The shots are Mario's rebuilt shots of Klay Thompson and Ray Allen, whose moments are known. Everything else is a made-up body.
 * This shows that finding and measuring is right for clean movement with tracking noise. It says nothing about real people on real cameras.
 */

type V = [number, number, number];
function randomFrom(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}
/** Turns a body about the vertical, swaps left and right, and adds noise in metres. */
function seenFrom(f: PoseFrame, t: number, o: { turn?: number; mirror?: boolean; noise?: number }, n: () => number): PoseFrame {
  const a = ((o.turn ?? 0) * Math.PI) / 180, joints: number[] = [], z = o.noise ?? 0;
  for (let i = 0; i < 33; i++) {
    const m = o.mirror && i > 10 ? (i % 2 ? i + 1 : i - 1) : i, k = o.mirror ? -1 : 1, [x, y, d] = [f.joints[m * 3] * k, f.joints[m * 3 + 1], f.joints[m * 3 + 2]];
    joints.push(x * Math.cos(a) + d * Math.sin(a) + n() * z, y + n() * z, d * Math.cos(a) - x * Math.sin(a) + n() * z);
  }
  return { t, joints, footHeight: Math.max(0, f.footHeight + n() * z * 0.5) };
}
interface Seen { fps?: number; times?: number; turn?: number; mirror?: boolean; noise?: number; seed?: number }
/** A film of one of the two shots, `times` in a row. Mario's players face the camera, so 90 turns them side on. */
function shots(who: ShooterId, { fps = 30, times = 1, turn = 90, seed = 1, ...o }: Seen = {}) {
  const out: PoseFrame[] = [], n = randomFrom(seed), long = END - START;
  for (let i = 0; i < times * long * fps; i++) { const s = i / fps; out.push(seenFrom(shotFrame(who, START + (s % long)).pose, s * 1000, { turn, ...o }, n)); }
  return out;
}
const film = (ms: number, fps: number, pose: (t: number) => PoseFrame, o: Seen = {}) => { const n = randomFrom(o.seed ?? 3), out: PoseFrame[] = []; for (let t = 0; t < ms; t += 1000 / fps) out.push(seenFrom(pose(t), t, o, n)); return out; };

/** A made-up overhand throw to the right with the right arm, bones of fixed length. `lazy` keeps the elbow low, the arm straight and the feet together. */
function throwing(t: number, lazy = false): PoseFrame {
  const joints = new Array<number>(99).fill(0), s = (t % 3000) / 1000;
  const keys: [at: number, upper: V, fore: V, step: number, spin: number][] = lazy
    ? [[0, [0, -1, 0.1], [0.4, -0.6, 0.2], 0.25, 60], [0.9, [0, -1, 0.1], [0.4, -0.6, 0.2], 0.25, 60], [1.35, [-0.6, -0.75, 0.3], [-0.5, 0.5, 0.2], 0.28, 50], [1.6, [0.3, -0.45, 0.85], [0.75, 0.55, 0.4], 0.3, 10], [1.9, [0.8, -0.6, 0.1], [0.5, -0.85, -0.1], 0.3, 0], [3, [0, -1, 0.1], [0.4, -0.6, 0.2], 0.25, 60]]
    : [[0, [0, -1, 0.1], [0.5, 0.2, 0.2], 0.3, 80], [0.9, [0, -1, 0.1], [0.5, 0.2, 0.2], 0.3, 80], [1.35, [-0.55, 0.12, 0.8], [-0.55, 0.85, -0.15], 1.05, 50], [1.6, [0.4, 0.2, 0.88], [0.7, 0.5, 0.5], 1.1, 0], [1.9, [0.8, -0.6, 0.1], [0.5, -0.85, -0.1], 1.05, -20], [3, [0, -1, 0.1], [0.5, 0.2, 0.2], 0.3, 80]];
  let k = 0; while (k < keys.length - 2 && keys[k + 1][0] <= s) k++;
  const a = keys[k], b = keys[k + 1], w = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0]))), u = b[0] === 1.6 ? w * w : a[0] === 1.6 ? 1 - (1 - w) ** 2 : w * w * (3 - 2 * w), mix = (x: number, y: number) => x + (y - x) * u;
  const unit = (v: V): V => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; }, dir = (i: 1 | 2) => unit(a[i].map((x, c) => mix(x, b[i][c])) as V);
  const put = (i: number, p: V) => { for (let c = 0; c < 3; c++) joints[i * 3 + c] = p[c]; }, go = (p: V, d: V, l: number): V => [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
  const step = mix(a[3], b[3]), spin = (mix(a[4], b[4]) * Math.PI) / 180, drop = Math.sqrt(0.85 ** 2 - (step / 2) ** 2);
  for (const side of ['left', 'right'] as const) {
    const j = sideJoints(side), z = side === 'right' ? 1 : -1, across = (w2: number): V => [-z * Math.sin(spin) * w2, 0, z * Math.cos(spin) * w2];
    const hip = go([0, 0.06 + drop, 0], across(1), 0.12), top = go([0, 0.56 + drop, 0], across(1), 0.19), x = side === 'left' ? step / 2 : -step / 2;
    put(j.hip, hip); put(j.knee, [x * 0.55, 0.06 + drop * 0.5 + 0.02, z * 0.1]); put(j.ankle, [x, 0.06, z * 0.1]); put(j.shoulder, top);
    put(side === 'left' ? J.leftHeel : J.rightHeel, [x - 0.05, 0, z * 0.1]); put(side === 'left' ? J.leftFoot : J.rightFoot, [x + 0.15, 0, z * 0.1]);
    const upper = side === 'right' ? dir(1) : unit([0.3, -0.95, -0.1]), fore = side === 'right' ? dir(2) : unit([0.5, -0.6, 0.1]), elbow = go(top, upper, 0.29), wrist = go(elbow, fore, 0.26);
    put(j.elbow, elbow); put(j.wrist, wrist); put(j.index, go(wrist, fore, 0.1)); put(side === 'left' ? J.leftEar : J.rightEar, go([0, 0.78 + drop, 0], across(1), 0.07));
  }
  put(J.nose, [0.1, 0.76 + drop, 0.02]);
  return { t, joints, footHeight: 0 };
}

const shot = skillOf('shot')!;
const label = (a: { moments: { label: string; t: number }[] }, l: string) => a.moments.find((m) => m.label === l)?.t;

describe('jump shots', () => {
  const cases = (['klay', 'ray'] as const).flatMap((who) => [15, 30, 60].flatMap((fps) => [0, 0.01, 0.02].map((noise) => ({ who, fps, noise }))));
  it.each(cases)('finds every shot of $who at $fps pictures a second with $noise m noise', ({ who, fps, noise }) => {
    for (const mirror of [false, true]) {
      const found = findShots(shots(who, { fps, noise, mirror, times: 3 }));
      expect(found).toHaveLength(3);
      found.forEach((a, i) => {
        expect(a.side).toBe(mirror ? 'left' : 'right');
        const at = (i * (END - START) + SHOOTERS[who].at.release - START) * 1000;
        expect(Math.abs(label(a, 'Release')! - at)).toBeLessThan(noise > 0.01 ? 110 : 70);
        expect(Math.abs(a.values.kneeBend! - SHOOTERS[who].knee)).toBeLessThan(8);
        expect(a.values.follow).toBeGreaterThan(1);
      });
    }
  });
  it('measures the same from any side', () => {
    const [side] = findShots(shots('klay'));
    for (const turn of [-90, 60, 40]) for (const id of ['kneeBend', 'setElbow', 'releaseElbow', 'armUp']) expect(Math.abs(findShots(shots('klay', { turn }))[0].values[id]! - side.values[id]!), `${id} at ${turn}`).toBeLessThan(2);
  });
  it('leaves out what a camera in front cannot see', () => {
    const [a] = findShots(shots('klay', { turn: 0 }));
    expect(a.values).toMatchObject({ kneeBend: null, setElbow: null, armUp: null, lean: null });
    expect(a.values.releaseElbow).toBeGreaterThan(160);
  });
  it('gives both players a clean form score, and shows how they differ', () => {
    for (const who of ['klay', 'ray'] as const) for (const noise of [0, 0.01]) expect(gradeSet(findShots(shots(who, { noise, times: 3 })), fullCheck(shot).stats, shot.stats).score, who).toBeGreaterThanOrEqual(97);
    const [klay] = findShots(shots('klay')), [ray] = findShots(shots('ray'));
    expect(ray.values.release! - klay.values.release!).toBeGreaterThan(0.08);
    for (const s of shot.stats) { expect(Math.abs(s.pros!.klay - klay.values[s.id]!), s.id).toBeLessThan(s.unit === 's' ? 0.06 : 2.5); expect(Math.abs(s.pros!.ray - ray.values[s.id]!), s.id).toBeLessThan(s.unit === 's' ? 0.06 : 2.5); }
  });
  it('notices a dropped finish and a film that ends too soon', () => {
    const all = shots('klay'), release = (SHOOTERS.klay.at.release - START) * 1000;
    const cut = findShots(all.filter((f) => f.t < release + 420));
    expect(cut).toHaveLength(1);
    expect(cut[0].values.follow).toBeNull();
    expect(findShots(all.filter((f) => f.t < release + 900))[0].values.follow).toBeGreaterThan(0.7);
  });
  it('grades the arms of a film that cuts off the legs', () => {
    const legs = [J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot], found = findShots(shots('klay', { times: 2 }).map((f) => ({ ...f, hidden: legs })));
    expect(found).toHaveLength(2);
    expect(found[0].values).toMatchObject({ kneeBend: null, release: null, jump: null });
    expect(Math.abs(found[0].values.setElbow! - 90)).toBeLessThan(3); expect(found[0].values.releaseElbow).toBeGreaterThan(170);
  });
  it('keeps the frames of each shot apart, with the moments inside', () => {
    const found = findShots(shots('ray', { times: 3 }));
    found.forEach((a, i) => {
      const first = a.frames[0].t, last = a.frames.at(-1)!.t;
      expect(a.moments.every((m) => m.t >= first && m.t <= last)).toBe(true);
      expect(a.moments.map((m) => m.t)).toEqual([...a.moments.map((m) => m.t)].sort((x, y) => x - y));
      if (i) expect(first).toBeGreaterThan(label(found[i - 1], 'Release')!);
    });
  });
  it('does not see shots in other movements', () => {
    for (const ex of ['pushup', 'squat', 'broadjump', 'highjump'] as const) expect(findShots(film(12_000, 30, (t) => move(ex, t), { noise: 0.008 })), ex).toHaveLength(0);
    expect(findShots(film(9000, 30, throwing, { noise: 0.008 }))).toHaveLength(0);
    expect(findShots([])).toEqual([]);
  });
});

describe('throws', () => {
  it.each([15, 30, 60])('finds every throw at %i pictures a second, with either arm', (fps) => {
    for (const mirror of [false, true]) {
      const found = findThrows(film(9000, fps, throwing, { noise: 0.008, mirror }));
      expect(found).toHaveLength(3);
      found.forEach((a, i) => {
        expect(a.side).toBe(mirror ? 'left' : 'right');
        expect(Math.abs(label(a, 'Release')! - (i * 3000 + 1600))).toBeLessThan(130);
        expect(a.values.elbowHigh).toBeGreaterThan(75); expect(a.values.stride).toBeGreaterThan(0.45); expect(a.values.handSpeed).toBeGreaterThan(3.5);
      });
    }
  });
  it('gives good form more than bad form', () => {
    const s = skillOf('throw')!, score = (lazy: boolean) => { const a = findThrows(film(9000, 30, (t) => throwing(t, lazy))); expect(a.length).toBe(3); return gradeSet(a, fullCheck(s).stats, s.stats).score!; };
    expect(score(false)).toBeGreaterThan(90);
    expect(score(true)).toBeLessThan(65);
  });
  it('does not see throws in other movements', () => {
    for (const ex of ['pushup', 'squat', 'broadjump', 'highjump'] as const) expect(findThrows(film(12_000, 30, (t) => move(ex, t), { noise: 0.008 })), ex).toHaveLength(0);
    for (const who of ['klay', 'ray'] as const) expect(findThrows(shots(who, { times: 3 })), who).toHaveLength(0);
  });
});

describe('jumps and repetitions', () => {
  it.each(['broadjump', 'highjump'] as const)('measures every %s, and distance only with a height', (kind) => {
    const pictures = film(11_100, 60, (t) => move(kind, t)), found = findJumps(pictures, kind, { height: 175 });
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (const a of found) {
      expect(a.values.dip).toBeGreaterThan(50); expect(a.values.legs).toBeGreaterThan(140); expect(a.values.height).toBeGreaterThan(3);
      expect(a.moments.map((m) => m.label)).toEqual(['Dip', 'Take-off', 'Top', 'Landing']);
      if (kind === 'broadjump') expect(a.values.distance).toBeGreaterThan(80);
    }
    expect(findJumps(pictures, kind).every((a) => a.values.distance === null)).toBe(true);
  });
  it('counts push-ups and squats as attempts, also when the film ends right after the last one', () => {
    for (const [id, long] of [['pushup', 2300], ['squat', 2700]] as const) {
      const found = findReps(film(long * 4 - 60, 30, (t) => move(id, t), { noise: 0.005 }), MOVES[id] as Move, id);
      expect(found, id).toHaveLength(4);
      for (const a of found) { expect(a.values.range).toBeLessThan(120); expect(a.values.tempo).toBeGreaterThan(0.5); expect(a.frames.length).toBeGreaterThan(10); }
    }
  });
  it('makes one attempt of a hold and says how long it lasted', () => {
    // Lying still in a push-up position is a plank on straight arms.
    const found = findReps(film(12_000, 30, () => move('pushup', 0), { noise: 0.004 }), MOVES.plank as Move, 'plank');
    expect(found).toHaveLength(1);
    expect(found[0].values.held).toBeGreaterThan(11);
  });
  it('takes any of its movements without breaking on an empty or tiny film', () => {
    for (const s of SKILLS) { expect(s.find([]), s.id).toEqual([]); expect(s.find(film(150, 30, (t) => move('squat', t))), s.id).toEqual([]); }
  });
});

describe('grading', () => {
  const stat = { id: 'a', label: 'Knee bend', unit: '°' as const, good: [90, 130] as [number, number], points: 60, high: { cue: 'Bend more', title: 'Load', how: [] }, low: { cue: 'Bend less', title: 'Less', how: [] } };
  const other = { id: 'b', label: 'Hold the finish', unit: 's' as const, good: [0.5, 9] as [number, number], points: 40, low: { cue: 'Hold it', title: 'Freeze', how: [] } };
  const attempt = (a: number | null, b: number | null) => ({ skill: 'x', side: 'right' as const, frames: [], moments: [], values: { a, b } });
  it('scores only what was seen and names the most costly mistake with its true number', () => {
    const g = gradeSet([attempt(150, 1), attempt(152, 1), attempt(110, 0.8)], [stat, other], [stat, other]);
    expect(g.graded.map((x) => x.score)).toEqual([54, 49, 100]);
    expect(g.fix).toMatchObject({ cue: 'Bend more', fact: 'Knee bend: 151° in 2 of 3. Good is 90° to 130°.' });
    expect(g.good).toBe('Hold the finish: 1.0 s, right where it should be every time.');
    expect(gradeSet([attempt(120, null)], [stat, other], [stat, other]).score).toBe(100);
    expect(gradeSet([attempt(null, null)], [stat, other], [stat, other]).score).toBeNull();
  });
  it('gives no grade when most of the form was out of view, and one unseen attempt does not spoil the others', () => {
    const half = gradeSet([attempt(null, 1)], [stat, other], [stat, other]);
    expect(half.score).toBeNull(); expect(half.points).toEqual([{ won: 0, seen: 0 }]);
    expect(half.rows).toMatchObject([{ you: null, ok: null }, { you: 1, ok: true }]);
    expect(gradeSet([attempt(null, 1), attempt(110, 1)], [stat, other], [stat, other])).toMatchObject({ score: 100, graded: [{ score: null }, { score: 100 }] });
  });
  it('writes numbers and ranges in plain words', () => {
    expect([say(1.26, 's'), say(110.4, '°'), say(0.5, '×'), sayRange(other), sayRange({ ...stat, low: undefined })]).toEqual(['1.3 s', '110°', '0.5 body lengths', '0.5 s or more', '130° or less']);
  });
  it('shares 100 points in every lesson of every movement', () => {
    for (const s of SKILLS) for (const l of [...COURSES[s.id], fullCheck(s)]) expect(l.stats.reduce((a, x) => a + x.points, 0), l.id).toBe(100);
  });
  it('understands the names people use', () => {
    expect(['three pointer jump shot', 'throwing a football', 'broad jump', 'vertical jump', 'pull ups', 'curl-up', 'push up'].map((t) => skillFor(t)?.id)).toEqual(['shot', 'throw', 'broadjump', 'highjump', 'pullup', 'curlup', 'pushup']);
  });
});

describe('a session with a made-up camera', () => {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  function start(o: { frames?: PoseFrame[]; stop?: () => Promise<{ frames: PoseFrame[]; film: string | null; start?: number }>; open?: () => Promise<Camera>; air?: AirSample[] } = {}) {
    const seen: FormState[] = [], closed = { times: 0 }, frames = o.frames ?? shots('klay', { times: 5 });
    let tell: (f: PoseFrame | null) => void = () => {};
    const camera: Camera = { video: {} as HTMLVideoElement, onFrame: (t) => { tell = t; }, record() {}, stop: o.stop ?? (async () => ({ frames, film: null, start: 5000 })), close: () => { closed.times++; } };
    const tools: FilmTools = { open: o.open ?? (async () => camera), read: async (_f, report) => { report(0.5, frames.slice(0, 200)); report(1, frames); return { frames, film: null }; } };
    const session = new FormSession({ save: () => true, tools, today: () => new Date(2026, 11, 27), air: o.air && { onStatus: (t) => { t('streaming'); return () => {}; }, between: () => o.air!, connect() {}, close() {} } });
    session.subscribe((s) => seen.push(s));
    return { session, seen, closed, camera, frame: (f: PoseFrame | null) => tell(f) };
  }
  it('goes from the home screen to stars with a clip', async () => {
    const { session, seen } = start();
    session.choose('shot-1'); await session.clip(new File([], 'shot.mov'));
    const s = session.state;
    if (s.phase !== 'result') throw new Error(s.phase);
    expect(s.attempts).toHaveLength(5); expect(s.score).toBe(100); expect(s.earned.stars).toBe(3); expect(s.next?.id).toBe('shot-2');
    expect(seen.some((x) => x.phase === 'reading' && x.found > 0)).toBe(true);
    session.next(); expect(session.state).toMatchObject({ phase: 'lesson', lesson: { id: 'shot-2' } });
  });
  it('gives no grade, no stars and a reason when the film was made from the front', async () => {
    const { session } = start({ frames: shots('klay', { times: 3, turn: 0 }) });
    session.check(); await session.clip(new File([], 'x.mp4'));
    expect(session.state).toMatchObject({ phase: 'result', score: null, earned: { stars: 0, xp: 0 } });
    expect(session.state.message).toContain('Only 2 of 5 checks could be seen');
  });
  it('says so when there is nothing to grade', async () => {
    const { session } = start({ frames: film(4000, 30, (t) => move('squat', t)) });
    session.check(); await session.clip(new File([], 'x.mp4'));
    expect(session.state).toMatchObject({ phase: 'result', attempts: [], score: null, earned: { stars: 0 } });
    expect(session.state.message).toContain('No shots found');
  });
  it('keeps what was tracked when the camera is lost, and never stays stuck', async () => {
    const { session, frame, closed } = start({ stop: () => Promise.reject(new Error('gone')) });
    session.choose('shot-1'); session.openCamera(); await wait(0);
    expect(session.state).toMatchObject({ phase: 'record', camera: 'on', inView: false });
    session.record(); await wait(3050);
    expect(session.state).toMatchObject({ phase: 'record', seconds: 0 });
    for (const f of shots('klay', { times: 2 })) frame(f);
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result' });
    if (session.state.phase === 'result') expect(session.state.attempts).toHaveLength(2);
    expect(closed.times).toBeGreaterThan(0);
  }, 8000);
  it('tells the player when the camera is blocked, and closes a camera that opens too late', async () => {
    const blocked = start({ open: () => Promise.reject(new Error('no')) });
    blocked.session.choose('shot-1'); await blocked.session.openCamera();
    expect(blocked.session.state).toMatchObject({ phase: 'record', camera: 'blocked' });
    let done: (c: Camera) => void = () => {};
    const slow = start({ open: () => new Promise((r) => { done = r; }) });
    slow.session.choose('shot-1'); const opening = slow.session.openCamera(); slow.session.back(); done(slow.camera); await opening;
    expect(slow.closed.times).toBe(1); expect(slow.session.state.phase).toBe('home');
  });
  it('keeps a height only when it can be true', () => {
    const { session } = start();
    session.setHeight(171.6); expect(session.state.height).toBe(172);
    for (const bad of [20, 400, NaN]) { session.setHeight(bad); expect(session.state.height).toBeNull(); }
  });
});
