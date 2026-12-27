import { describe, expect, it } from 'vitest';
import { GameSpec, type Rep } from '../src/contract';
import { checkMove, findMove, HOLD_PIECE, Move, MoveCounter, MOVES, notReady, rulesFor, type MoveId } from '../src/moves';
import { jointAngle } from '../src/moves/body';
import { J, sideJoints, type PoseFrame } from '../src/types';

/*
 * Every movement here is made up: a stick figure moved by known angles, with noise added.
 * It shows that the counting is right for clean movement. It says nothing about real people in front of a real camera.
 */

type V3 = [number, number, number];
interface Limb { shoulder: number; elbow: number; hip: number; knee: number }
interface Figure {
  /** Direction from hips to shoulders, seen from the player's right. 90 stands, 0 lies face down, 180 lies face up. */
  trunk: number;
  left: Limb;
  right: Limb;
  /** Arms lift sideways instead of forward. */
  out?: boolean;
  /** Tips the whole body over sideways, in degrees. */
  roll?: number;
  /** 0 is side on with the right side near, 90 faces the camera, 180 is side on with the left side near. */
  turn?: number;
}
const rad = (d: number) => (d * Math.PI) / 180;

function randomFrom(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

function draw(t: number, b: Figure, noise: () => number, size = 0.008): PoseFrame {
  const joints = new Array<number>(99).fill(0), yaw = rad(b.turn ?? 0), roll = rad(b.roll ?? 0);
  // Body axes: forward, up, left. Then tip it over sideways, and turn it to the camera.
  const put = (i: number, [f, u, l]: V3) => {
    const up = u * Math.cos(roll) + l * Math.sin(roll), left = l * Math.cos(roll) - u * Math.sin(roll);
    const p = [f * Math.cos(yaw) + left * Math.sin(yaw), up + 1, f * Math.sin(yaw) - left * Math.cos(yaw)];
    for (let k = 0; k < 3; k++) joints[i * 3 + k] = p[k] + noise() * size;
  };
  const go = (from: V3, a: number, l: number): V3 => [from[0] + l * Math.cos(rad(a)), from[1] + l * Math.sin(rad(a)), from[2]];
  for (const side of ['left', 'right'] as const) {
    const s = sideJoints(side), sign = side === 'left' ? 1 : -1, limb = b[side];
    const hip: V3 = [0, 0, sign * 0.12], thigh = b.trunk + 360 - limb.hip, knee = go(hip, thigh, 0.43), shin = thigh - 180 + limb.knee, ankle = go(knee, shin, 0.42);
    const top = go([0, 0, sign * 0.19], b.trunk, 0.5);
    put(s.hip, hip); put(s.knee, knee); put(s.ankle, ankle);
    put(side === 'left' ? J.leftHeel : J.rightHeel, go(ankle, shin + 20, 0.05)); put(side === 'left' ? J.leftFoot : J.rightFoot, go(ankle, shin + 90, 0.18));
    const arm = (a: number, l: number, from: V3): V3 => {
      if (!b.out) return go(from, b.trunk + 180 + a, l);
      const down = go([0, 0, 0], b.trunk + 180, l * Math.cos(rad(a)));
      return [from[0] + down[0], from[1] + down[1], from[2] + sign * l * Math.sin(rad(a))];
    };
    const elbow = arm(limb.shoulder, 0.29, top), wrist = arm(limb.shoulder + 180 - limb.elbow, 0.26, elbow);
    put(s.shoulder, top); put(s.elbow, elbow); put(s.wrist, wrist); put(s.index, arm(limb.shoulder + 180 - limb.elbow, 0.1, wrist));
    put(side === 'left' ? J.leftEar : J.rightEar, go([0, 0, sign * 0.07], b.trunk, 0.72));
  }
  const head = go([0, 0, 0], b.trunk, 0.7);
  put(J.nose, go(head, b.trunk - 90, 0.11));
  return { t, joints, footHeight: 0 };
}

const same = (limb: Limb) => ({ left: limb, right: { ...limb } });
const STAND: Limb = { shoulder: 8, elbow: 165, hip: 176, knee: 174 };
const between = (id: MoveId, u: number) => MOVES[id].rest + (MOVES[id].turn - MOVES[id].rest) * u;

/** What the body looks like when a movement is a share `u` of the way (left, right). */
const FIGURES: Record<MoveId, (u: number, v: number) => Figure> = {
  pushup: (u) => ({ trunk: 14, ...same({ shoulder: 72 - 40 * u, elbow: between('pushup', u), hip: 177, knee: 176 }) }),
  squat: (u) => ({ trunk: 88 - 35 * u, ...same({ shoulder: 20 + 60 * u, elbow: 160, hip: 174 - 90 * u, knee: between('squat', u) }) }),
  curlup: (u) => ({ trunk: 50 + between('curlup', u), ...same({ shoulder: 20, elbow: 160, hip: between('curlup', u), knee: 80 }) }),
  situp: (u) => ({ trunk: 50 + between('situp', u), ...same({ shoulder: 60, elbow: 60, hip: between('situp', u), knee: 80 }) }),
  plank: () => ({ trunk: 10, ...same({ shoulder: 85, elbow: 90, hip: 177, knee: 177 }) }),
  sideplank: () => ({ trunk: 90, roll: 72, turn: 90, ...same({ shoulder: 80, elbow: 90, hip: 177, knee: 177 }) }),
  pullup: (u) => ({ trunk: 88, turn: 90, ...same({ shoulder: 172 - 100 * u, elbow: between('pullup', u), hip: 170, knee: 160 }) }),
  deadhang: () => ({ trunk: 90, turn: 90, ...same({ shoulder: 174, elbow: 172, hip: 174, knee: 170 }) }),
  lunge: (u) => ({ trunk: 88, left: { ...STAND, hip: 172 - 74 * u, knee: between('lunge', u) }, right: { ...STAND, hip: 178, knee: between('lunge', u) } }),
  glutebridge: (u) => ({ trunk: 180 + 25 * u, ...same({ shoulder: 10, elbow: 170, hip: between('glutebridge', u), knee: 85 }) }),
  legraise: (u) => ({ trunk: 180, ...same({ shoulder: 10, elbow: 170, hip: between('legraise', u), knee: 172 }) }),
  wallsit: () => ({ trunk: 90, ...same({ shoulder: 10, elbow: 165, hip: 93, knee: 96 }) }),
  dip: (u) => ({ trunk: 86 - 12 * u, ...same({ shoulder: -8 - 40 * u, elbow: between('dip', u), hip: 170, knee: 120 }) }),
  bicepscurl: (u, v) => ({ trunk: 90, left: { ...STAND, elbow: between('bicepscurl', u) }, right: { ...STAND, elbow: between('bicepscurl', v) } }),
  shoulderpress: (u) => ({ trunk: 90, turn: 90, out: true, ...same({ ...STAND, shoulder: 75 + 90 * u, elbow: between('shoulderpress', u) }) }),
  lateralraise: (u) => ({ trunk: 90, turn: 90, out: true, ...same({ ...STAND, shoulder: between('lateralraise', u) }) }),
  jumpingjack: (u) => ({ trunk: 90, turn: 90, out: true, ...same({ ...STAND, shoulder: between('jumpingjack', u) }) }),
  hinge: (u) => ({ trunk: 88 - 72 * u, ...same({ ...STAND, shoulder: 10 + 60 * u, hip: between('hinge', u), knee: 168 - 12 * u }) }),
  climber: (u, v) => ({ trunk: 16, left: { shoulder: 75, elbow: 170, hip: between('climber', u), knee: 170 - 80 * u }, right: { shoulder: 75, elbow: 170, hip: between('climber', v), knee: 170 - 80 * v } }),
  running: (u, v) => ({ trunk: 82, left: { shoulder: 30, elbow: 90, hip: between('running', u), knee: 165 - 75 * u }, right: { shoulder: -20, elbow: 90, hip: between('running', v), knee: 165 - 75 * v } }),
  hangingraise: (u) => ({ trunk: 90, ...same({ shoulder: 174, elbow: 172, hip: between('hangingraise', u), knee: 170 }) }),
  shot: (_, v) => ({ trunk: 88, left: STAND, right: { ...STAND, shoulder: 60 + 80 * v, elbow: between('shot', v) } }),
  throw: (_, v) => ({ trunk: 88, left: STAND, right: { ...STAND, shoulder: between('throw', v), elbow: 90 + 60 * v } }),
};

const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (6 * x - 15) + 10); };
interface Tempo { away: number; pause: number; back: number; rest: number }
const CALM: Tempo = { away: 900, pause: 150, back: 1100, rest: 500 };
const QUICK: Tempo = { away: 380, pause: 0, back: 420, rest: 150 };
const FAST: Partial<Record<MoveId, Tempo>> = { jumpingjack: QUICK, throw: QUICK, shot: QUICK };
const length = (p: Tempo) => p.away + p.pause + p.back + p.rest;

/** Share of the way at a time, for repetitions one after the other. It starts with a second of rest. */
function share(t: number, p: Tempo, reps: number, size = 1): number {
  const x = t - 1000, n = Math.floor(x / length(p)), at = x - n * length(p);
  if (x < 0 || n >= reps) return 0;
  return size * (at < p.away + p.pause ? smooth(at / p.away) : 1 - smooth((at - p.away - p.pause) / p.back));
}

interface Film { fps?: number; ms: number; seed?: number; noise?: number; change?: (f: PoseFrame, i: number) => PoseFrame | null }
function film(figure: (t: number) => Figure, { fps = 30, ms, seed = 1, noise = 0.008, change }: Film): PoseFrame[] {
  const random = randomFrom(seed), frames: PoseFrame[] = [];
  for (let i = 0; (i * 1000) / fps < ms; i++) {
    const t = 5000 + (i * 1000) / fps, f = draw(t, figure(t - 5000), random, noise), kept = change ? change(f, i) : f;
    if (kept) frames.push(kept);
  }
  return frames;
}
function run(move: Move, frames: PoseFrame[]) {
  const counter = new MoveCounter(move), reps: Rep[] = [];
  for (const f of frames) { const rep = counter.push(f); if (rep) reps.push(rep); }
  return { counter, reps };
}
/** Films some repetitions of a library move and counts them. */
function play(id: MoveId, reps: number, o: Partial<Film> & { size?: number; tempo?: Tempo; figure?: (u: number, v: number) => Figure } = {}) {
  const p = o.tempo ?? FAST[id] ?? CALM, figure = o.figure ?? FIGURES[id];
  return run(MOVES[id], film((t) => { const u = share(t, p, reps, o.size); return figure(u, u); }, { ...o, ms: o.ms ?? 1000 + reps * length(p) + 1000 }));
}

const ids = Object.keys(MOVES) as MoveId[];
const repMoves = ids.filter((id) => MOVES[id].kind === 'reps'), holds = ids.filter((id) => MOVES[id].kind === 'hold');

describe('counting repetitions of every move', () => {
  for (const fps of [15, 30]) {
    it.each(repMoves)(`%s at ${fps} frames a second`, (id) => {
      for (const seed of [1, 2, 3]) {
        const { reps } = play(id, 6, { fps, seed }), p = FAST[id] ?? CALM, m = MOVES[id];
        expect(reps.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6]);
        const [down, up] = m.first === 'down' ? [p.away, p.back] : [p.back, p.away];
        // The angle this figure really makes. Hips are narrower than shoulders, so a raised arm measures a little more than its lift.
        const truth = jointAngle(draw(0, FIGURES[id](1, 1), () => 0), m.joint, 'right')!;
        const average = (pick: (r: Rep) => number | null) => reps.reduce((a, r) => a + pick(r)!, 0) / reps.length;
        // Elbows and wrists are close together, so the same noise turns them more.
        expect(Math.abs(average((r) => r.lowAngle) - truth)).toBeLessThan(5);
        for (const r of reps) expect(Math.abs(r.lowAngle! - truth)).toBeLessThan(10);
        expect(Math.abs(average((r) => r.downMs) / down - 1)).toBeLessThan(0.2);
        expect(Math.abs(average((r) => r.upMs) / up - 1)).toBeLessThan(0.2);
        for (const [i, r] of reps.entries()) {
          const began = 6000 + i * length(p);
          expect(r.start).toBeLessThan(r.bottom); expect(r.bottom).toBeLessThan(r.end);
          expect(Math.abs(r.bottom - (began + p.away + p.pause / 2))).toBeLessThan(250);
          expect(r).toMatchObject({ seenBy: 'camera', shake: null, headTilt: null });
          if (m.straight) expect(r.lineOff!).toBeLessThan(10); else expect(r.lineOff).toBeNull();
        }
      }
    });
  }

  it('works with either side to the camera, and when turned a little', () => {
    for (const turn of [180, 25, 155, -20]) expect(play('squat', 4, { figure: (u, v) => ({ ...FIGURES.squat(u, v), turn }) }).reps).toHaveLength(4);
  });
  it('counts reps without a pause between them', () => {
    expect(play('pushup', 8, { tempo: { away: 500, pause: 0, back: 500, rest: 0 } }).reps).toHaveLength(8);
    expect(play('squat', 8, { tempo: { away: 600, pause: 0, back: 600, rest: 0 }, fps: 15 }).reps).toHaveLength(8);
  });
  it('does not count a pause at the bottom as time going down', () => {
    const { reps } = play('squat', 3, { tempo: { away: 1500, pause: 2000, back: 800, rest: 600 } });
    expect(reps).toHaveLength(3);
    for (const r of reps) { expect(Math.abs(r.downMs! / 1500 - 1)).toBeLessThan(0.25); expect(Math.abs(r.upMs! / 800 - 1)).toBeLessThan(0.25); }
  });
  it('counts a shallow rep and reports how shallow it was, but ignores a small one', () => {
    const shallow = play('pushup', 4, { size: 0.7 });
    expect(shallow.reps).toHaveLength(4);
    for (const r of shallow.reps) expect(Math.abs(r.lowAngle! - 112.5)).toBeLessThan(8);
    expect(play('pushup', 4, { size: 0.22 }).reps).toHaveLength(0);
    expect(play('squat', 4, { size: 0.22 }).reps).toHaveLength(0);
  });
  it('starts from how this person rests, not only from the ideal angle', () => {
    const { reps } = play('pushup', 4, { figure: (u, v) => { const f = FIGURES.pushup(u, v), elbow = 148 - 58 * u; return { ...f, ...same({ ...f.left, elbow }) }; } });
    expect(reps).toHaveLength(4);
  });
  it('sees hips that sag in a push-up', () => {
    const { reps } = play('pushup', 3, { figure: (u, v) => { const f = FIGURES.pushup(u, v); return { ...f, ...same({ ...f.left, hip: 177 - 25 * u }) }; } });
    expect(reps).toHaveLength(3);
    for (const r of reps) expect(r.lineOff!).toBeGreaterThan(14);
  });
});

describe('what must not be counted', () => {
  it('standing still, with a lot of noise', () => {
    for (const id of repMoves) expect(run(MOVES[id], film(() => FIGURES[id](0, 0), { ms: 20_000, noise: 0.012 })).reps, id).toHaveLength(0);
  });
  it('the right joint in the wrong body position', () => {
    // Bending the arms while standing is not a push-up, and not a pull-up either.
    const standing = (u: number): Figure => ({ trunk: 90, ...same({ ...STAND, elbow: 165 - 75 * u }) });
    expect(play('pushup', 4, { figure: standing }).reps).toHaveLength(0);
    expect(play('pullup', 4, { figure: standing }).reps).toHaveLength(0);
    // Lying on the back is not facing the floor.
    expect(play('situp', 4, { figure: (u) => ({ trunk: 0 + 70 * u, ...same({ ...STAND, hip: 130 - 70 * u }) }) }).reps).toHaveLength(0);
  });
  it('walking past, which bends one knee at a time', () => {
    const step = (t: number) => Math.max(0, Math.sin((2 * Math.PI * t) / 1100));
    const walk = (t: number): Figure => ({ trunk: 88, left: { ...STAND, knee: 174 - 62 * step(t), hip: 176 - 25 * step(t) }, right: { ...STAND, knee: 174 - 62 * step(t + 550), hip: 176 - 25 * step(t + 550) } });
    expect(run(MOVES.squat, film(walk, { ms: 12_000 })).reps).toHaveLength(0);
  });
  it('getting up from the floor after sit-ups', () => {
    const { reps } = run(MOVES.situp, film((t) => {
      const u = share(t, CALM, 3), up = smooth((t - 1000 - 3 * length(CALM) - 500) / 1500);
      return up > 0 ? { trunk: 180 - 90 * up, ...same({ ...STAND, hip: 130 + 46 * up - 70 * Math.sin(Math.PI * up), knee: 80 + 94 * up }) } : FIGURES.situp(u, u);
    }, { ms: 15_000 }));
    expect(reps).toHaveLength(3);
  });
  it('one frame where the tracker jumps', () => {
    const wild = (f: PoseFrame, i: number) => { if (i % 40 === 20) for (const j of [J.leftWrist, J.rightWrist]) { f.joints[j * 3] += 0.4; f.joints[j * 3 + 1] += 0.3; } return f; };
    expect(play('pushup', 5, { change: wild }).reps).toHaveLength(5);
    expect(run(MOVES.pushup, film(() => FIGURES.pushup(0, 0), { ms: 15_000, change: wild })).reps).toHaveLength(0);
  });
});

describe('when the camera loses the body', () => {
  const lose = (joints: number[]) => (f: PoseFrame) => { for (const j of joints) f.joints[j * 3] = NaN; return f; };
  it('gives nothing when a needed joint is never seen', () => {
    expect(play('pushup', 4, { change: lose([J.leftElbow, J.rightElbow]) }).reps).toHaveLength(0);
    expect(play('pushup', 4, { change: lose([J.leftShoulder]) }).reps).toHaveLength(0);
  });
  it('keeps counting with one arm hidden', () => {
    expect(play('pushup', 4, { change: lose([J.leftElbow]) }).reps).toHaveLength(4);
    expect(play('pullup', 4, { change: lose([J.rightWrist]) }).reps).toHaveLength(4);
  });
  it('leaves the line empty when no ankle is seen', () => {
    const { reps } = play('pushup', 3, { change: lose([J.leftAnkle, J.rightAnkle]) });
    expect(reps).toHaveLength(3);
    for (const r of reps) expect(r.lineOff).toBeNull();
  });
  it('survives short gaps, and drops the rep with a long one', () => {
    expect(play('squat', 6, { change: (f, i) => (i % 25 < 4 ? null : f) }).reps).toHaveLength(6);
    const second = 1000 + length(CALM), long = play('squat', 4, { change: (f) => (f.t - 5000 > second + 500 && f.t - 5000 < second + 1600 ? null : f) });
    expect(long.reps.map((r) => r.n)).toEqual([1, 2, 3]);
  });
  it('ignores frames that go back in time or repeat', () => {
    const frames = film((t) => { const u = share(t, CALM, 3); return FIGURES.squat(u, u); }, { ms: 10_000 });
    expect(run(MOVES.squat, frames.flatMap((f, i) => [f, f, frames[Math.max(0, i - 5)]])).reps).toHaveLength(3);
  });
});

describe('moves where either side counts', () => {
  const curls = (left: (t: number) => number, right: (t: number) => number, ms = 14_000) => run(MOVES.bicepscurl, film((t) => FIGURES.bicepscurl(left(t), right(t)), { ms }));
  it('counts both arms together once', () => {
    expect(curls((t) => share(t, CALM, 4), (t) => share(t, CALM, 4)).reps).toHaveLength(4);
    expect(curls((t) => share(t, CALM, 4), (t) => share(t - 150, CALM, 4)).reps).toHaveLength(4);
  });
  it('counts one arm, and says which', () => {
    const { reps, counter } = curls(() => 0, (t) => share(t, CALM, 4));
    expect(reps).toHaveLength(4);
    expect(counter.side).toBe('right');
  });
  it('counts arms that take turns', () => {
    const tempo = { ...CALM, rest: CALM.away + CALM.pause + CALM.back };
    expect(curls((t) => share(t, tempo, 2), (t) => share(t - length(tempo) / 2, tempo, 2)).reps).toHaveLength(4);
  });
});

describe('holds', () => {
  for (const fps of [15, 30]) {
    it.each(holds)(`%s gives a rep for every five seconds at ${fps} frames a second`, (id) => {
      const { reps, counter } = run(MOVES[id], film(() => FIGURES[id](0, 0), { ms: 16_500, fps }));
      expect(reps.map((r) => r.n)).toEqual([1, 2, 3]);
      for (const r of reps) {
        expect(r.end - r.start).toBeGreaterThanOrEqual(HOLD_PIECE); expect(r.end - r.start).toBeLessThan(HOLD_PIECE + 100);
        expect(r).toMatchObject({ downMs: null, upMs: null });
        expect(Math.abs(r.lowAngle! - MOVES[id].turn)).toBeLessThan(8);
      }
      expect(counter.held).toBeGreaterThan(16_000);
    });
  }
  const plankWithDrop = (from: number, to: number) => film((t) => ({ ...FIGURES.plank(0, 0), ...same({ shoulder: 85, elbow: 90, hip: t > from && t < to ? 120 : 177, knee: 177 }) }), { ms: 12_000 });
  it('starts again after a real break, but forgives a wobble', () => {
    expect(run(MOVES.plank, plankWithDrop(4000, 5500)).reps).toHaveLength(1);
    expect(run(MOVES.plank, plankWithDrop(4000, 4250)).reps).toHaveLength(2);
    expect(run(MOVES.plank, plankWithDrop(8000, 12_000)).counter.held).toBe(0);
  });
  it('gives nothing for standing up straight or lying on the back', () => {
    expect(run(MOVES.plank, film(() => ({ trunk: 90, ...same(STAND) }), { ms: 12_000 })).reps).toHaveLength(0);
    expect(run(MOVES.plank, film(() => ({ trunk: 180, ...same(STAND) }), { ms: 12_000 })).reps).toHaveLength(0);
  });
});

describe('running and other steps', () => {
  /** Left and right take turns, one lift each `period`. */
  const steps = (id: 'running' | 'climber', period: number, left = 1, right = 1, o: Partial<Film> = {}) => {
    const lift = (t: number) => (t < 0 ? 0 : (1 - Math.cos((2 * Math.PI * t) / period)) / 2);
    return run(MOVES[id], film((t) => FIGURES[id](left * lift(t - 500), right * lift(t - 500 - period / 2)), { ms: 10_500, ...o }));
  };
  for (const fps of [15, 30]) {
    it(`gives one rep for two steps, and the rhythm, at ${fps} frames a second`, () => {
      const { reps, counter } = steps('running', 750, 1, 1, { fps }), c = counter.cycle();
      expect(reps.length).toBeGreaterThanOrEqual(12); expect(reps.length).toBeLessThanOrEqual(13);
      for (const r of reps) { expect(Math.abs(r.lowAngle! - MOVES.running.turn)).toBeLessThan(8); expect(r).toMatchObject({ downMs: null, upMs: null }); }
      expect(Math.abs(c.stepsPerMinute! - 160)).toBeLessThan(5);
      expect(Math.abs(c.liftLeft! - 65)).toBeLessThan(5); expect(Math.abs(c.liftRight! - 65)).toBeLessThan(5);
      expect(Math.abs(c.lean! - 8)).toBeLessThan(2);
    });
  }
  it('sees one knee that lifts less', () => {
    const c = steps('running', 800, 1, 0.75).counter.cycle();
    expect(c.liftLeft! - c.liftRight!).toBeGreaterThan(9); expect(c.liftLeft! - c.liftRight!).toBeLessThan(19);
  });
  it('counts mountain climbers', () => { expect(steps('climber', 900).reps.length).toBeGreaterThanOrEqual(9); });
  it('has no numbers before there are enough steps', () => {
    expect(run(MOVES.running, film(() => FIGURES.running(0, 0), { ms: 4000 })).counter.cycle()).toEqual({ stepsPerMinute: null, liftLeft: null, liftRight: null, difference: null, lean: null });
  });
});

describe('getting ready', () => {
  const frame = (f: Figure) => draw(0, f, () => 0);
  it('is ready in the right position for every move', () => { for (const id of ids) expect(notReady(frame(FIGURES[id](0, 0)), MOVES[id]), id).toBeNull(); });
  it('says what to do when it is not', () => {
    expect(notReady(frame({ trunk: 90, ...same(STAND) }), MOVES.pushup)).toBe('Get down, facing the floor.');
    expect(notReady(frame({ trunk: 90, ...same(STAND) }), MOVES.pullup)).toBe('Hang from the bar.');
    expect(notReady({ t: 0, joints: new Array(99).fill(0), footHeight: 0 }, MOVES.squat)).toContain('whole body');
  });
});

describe('finding a move in a goal', () => {
  const id = (text: string) => { const f = findMove(text); return f?.as === 'move' ? `move ${f.id}` : f?.as === 'jump' ? `jump ${f.exercise}` : f?.as ?? null; };
  it.each([
    ['improve my pushups', 'move pushup'], ['Push-Ups', 'move pushup'], ['push up', 'move pushup'], ['pusups', 'move pushup'], ['curlups', 'move curlup'], ['curl ups', 'move curlup'], ['crunches', 'move curlup'],
    ['hold a plank for a minute', 'move plank'], ['planks', 'move plank'], ['side planks', 'move sideplank'], ['my first pull up', 'move pullup'], ['pullups etc', 'move pullup'], ['chin-ups', 'move pullup'],
    ['situp form', 'move situp'], ['sit-ups', 'move situp'], ['better squats', 'move squat'], ['lunges', 'move lunge'], ['jumping jacks', 'move jumpingjack'], ['bicep curls', 'move bicepscurl'], ['overhead press', 'move shoulderpress'],
    ['fix my running form', 'move running'], ['arm motion', 'move throw'], ['throwing', 'move throw'], ['deadlifts', 'move hinge'], ['mountain climbers', 'move climber'], ['dead hang', 'move deadhang'], ['hip thrusts', 'move glutebridge'],
    ['add 10 cm to my broad jump', 'jump broadjump'], ['standing long jump', 'jump broadjump'], ['jump higher', 'jump highjump'], ['vertical', 'jump highjump'], ['box jumps', 'jump highjump'],
    ['fix my jump shot', 'move shot'], ['basketball shot', 'move shot'], ['my free throws', 'move shot'],
    ['hanging leg raises', 'move hangingraise'], ['shooting form', 'move shot'], ['calf raises', 'no'], ['jump rope', 'no'], ['burpees', 'no'], ['grip strength', 'no'],
    ['get better at the cossack twist', null], ['be happy', null], ['', null], ['🏋️', null],
  ])('%s', (text, want) => { expect(id(text)).toBe(want); });

  it('says why not, and offers a move that works', () => {
    const f = findMove('calf raises');
    expect(f).toMatchObject({ as: 'no', closest: 'squat' });
    if (f?.as === 'no') expect(f.why.length).toBeGreaterThan(20);
  });
});

describe('a move the AI wrote', () => {
  const kick: Move = { ...MOVES.legraise, name: '  Standing knee raise ', rest: 172, turn: 90, position: 'standing', sides: 'either', cue: 'Knee up to your hip', how: ['Stand tall.', '', 'Lift one knee.', 'Lower it.', 'Too many lines.'] };
  it('is counted like any other', () => {
    const made = checkMove({ canMeasure: true, move: kick, why: '' });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.move.name).toBe('Standing knee raise');
    expect(made.move.how).toEqual(['Stand tall.', 'Lift one knee.', 'Lower it.']);
    const { reps } = run(made.move, film((t) => { const u = share(t, CALM, 5); return { trunk: 90, left: STAND, right: { ...STAND, hip: 172 - 82 * u, knee: 174 - 84 * u } }; }, { ms: 16_000 }));
    expect(reps).toHaveLength(5);
  });
  it('is refused when it cannot be measured or makes no sense', () => {
    expect(checkMove({ canMeasure: false, move: null, why: 'Fingers are too small to see.' })).toEqual({ ok: false, why: 'Fingers are too small to see.' });
    expect(checkMove({ canMeasure: true, move: { ...kick, turn: 165 }, why: '' }).ok).toBe(false);
    expect(checkMove({ canMeasure: true, move: { ...kick, turn: 400 }, why: '' }).ok).toBe(false);
    expect(checkMove({ canMeasure: true, move: { ...kick, joint: 'wrist' }, why: '' }).ok).toBe(false);
    for (const bad of [null, 'plank', {}, { canMeasure: true, move: null, why: '' }]) expect(checkMove(bad).ok).toBe(false);
  });
});

describe('the library', () => {
  it('passes the same check as the AI', () => { for (const id of ids) expect(checkMove({ canMeasure: true, move: MOVES[id], why: '' }), id).toEqual({ ok: true, move: MOVES[id] }); });
  it('has rules worth 100 points that a perfect set wins', () => {
    for (const id of [...repMoves, ...holds]) {
      const rules = rulesFor(MOVES[id]), reps = MOVES[id].kind === 'hold' ? run(MOVES[id], film(() => FIGURES[id](0, 0), { ms: 11_500 })).reps : play(id, 4).reps;
      expect(rules.reduce((a, r) => a + r.points, 0), id).toBe(100);
      expect(GameSpec.shape.rules.safeParse(rules).success, id).toBe(true);
      expect(reps.length, id).toBeGreaterThan(1);
      for (const rep of reps) for (const r of rules) {
        const v = rep[r.metric];
        expect(v, `${id} ${r.metric}`).not.toBeNull();
        expect(r.is === 'atMost' ? v! <= r.value + 3 : v! >= r.value - 3, `${id} ${r.metric} ${v}`).toBe(true);
      }
    }
  });
});
