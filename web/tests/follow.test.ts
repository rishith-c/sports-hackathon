import { describe, expect, it } from 'vitest';
import { turnSpeed } from '../src/analysis';
import { BEAT, clock, coachAt, fits, JUMP_DAY, LEAD, SHORT, STEPS, turnAt, type StepId } from '../src/follow/routine';
import { hint, judge, judgeHand, jumpHeight, mirror, Tally, together, type Verdict } from '../src/follow/score';
import { J, type HandSample, type PoseFrame } from '../src/types';
import { build, movesOf } from './bodies';

const coach = { body: build('leo').person, moves: movesOf('leo') }, other = { body: build('rosa').person, moves: movesOf('rosa') };
const ids = Object.keys(STEPS) as StepId[], long = (id: StepId) => STEPS[id].beats * BEAT * 1000;

/** What the coach does, 30 times a second. */
const lead = (id: StepId) => film(id, { who: coach, fps: 30, mirrored: false });
interface How { who?: typeof coach; fps?: number; late?: number; size?: number; shake?: number; mirrored?: boolean; extra?: number }
/** A player in front of the camera: another body, some delay, a little shaking, and a mirror image of the coach. */
function film(id: StepId, { who = other, fps = 30, late = 0, size = 1, shake = 0, mirrored = true, extra = 600 }: How = {}): PoseFrame[] {
  const step = STEPS[id], move = who.moves.find(step.move), out: PoseFrame[] = [];
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  who.body.play(who.moves, move, clock(step, 0));
  const still = who.body.frame(0);
  for (let t = mirrored ? -400 : 0; t <= long(id) + (mirrored ? extra : 0); t += 1000 / fps) {
    who.body.play(who.moves, move, clock(step, Math.max(0, t - late) / 1000 / BEAT));
    const f = who.body.frame(t);
    f.joints = f.joints.map((v, i) => still.joints[i] + (v - still.joints[i]) * size + random() * shake);
    f.footHeight *= size;
    out.push(mirrored ? mirror(f) : f);
  }
  return out;
}

describe('the routine', () => {
  it('puts moves one after the other and ends with the jump that is measured', () => {
    for (const r of [JUMP_DAY, SHORT]) {
      let at = LEAD;
      for (const t of r.turns) { expect(t.at).toBe(at); at += t.step.beats; }
      expect(r.turns.at(-1)!.step.id).toBe('jump');
      expect(turnAt(r, 0)).toBeNull();
      expect(turnAt(r, LEAD)!.index).toBe(0);
    }
    expect(JUMP_DAY.length * BEAT).toBeLessThan(75);
  });

  it.each(ids)('%s stays inside its recording, hits every key on the beat and never jerks', (id) => {
    const step = STEPS[id];
    expect(fits(coach.moves, step)).toBe(true);
    for (const [beat, s] of step.keys) expect(clock(step, beat)).toBeCloseTo(s, 6);
    for (let b = 0; b < step.beats; b += 0.02) expect(Math.abs(clock(step, b + 0.02) - clock(step, b)) / (0.02 * BEAT), `speed at ${b}`).toBeLessThan(3.1);
  });

  it.each(['tuck', 'jump'] as StepId[])('%s falls with real gravity, because time is not stretched in the air', (id) => {
    const step = STEPS[id], move = coach.moves.find(step.move), air: number[] = [];
    let real = 0, played = 0;
    for (let s = 0; s < coach.moves.length(move); s += 0.005) { coach.body.play(coach.moves, move, s); if (coach.body.frame(0).footHeight > 0.03) real += 0.005; }
    for (let t = 0; t < long(id) / 1000; t += 0.005) { coach.body.play(coach.moves, move, clock(step, t / BEAT)); if (coach.body.frame(0).footHeight > 0.03) { played += 0.005; air.push(t); } }
    expect(played / real).toBeGreaterThan(0.9); expect(played / real).toBeLessThan(1.1);
  });

  it('blends from one move into the next', () => {
    const second = JUMP_DAY.turns[2], a = coachAt(JUMP_DAY, second.at - 0.001), b = coachAt(JUMP_DAY, second.at + 0.001);
    expect(a.move).toBe('jacks'); expect(b.move).toBe('squat'); expect(b.from!.move).toBe('jacks'); expect(b.mix).toBeLessThan(0.01);
    expect(coachAt(JUMP_DAY, second.at + 1).from).toBeNull();
  });
});

describe('copying the coach', () => {
  it.each(ids)('%s: a good copy by another body is great, also with a shaky camera', (id) => {
    expect(judge(lead(id), film(id)).points, 'clean').toBeGreaterThanOrEqual(85);
    const v = judge(lead(id), film(id, { late: 110, shake: 0.03, fps: 24 }));
    expect(v.points, 'shaky').toBeGreaterThanOrEqual(72);
    expect(Math.abs(v.late! - 110), 'delay').toBeLessThanOrEqual(60);
  });

  it.each(ids)('%s: standing still scores nothing, and another move scores little', (id) => {
    expect(judge(lead(id), film(id, { size: 0, shake: 0.03 })).points).toBeLessThan(20);
    for (const wrong of ids) {
      if (wrong === id || (['tuck', 'jump'] as string[]).includes(id) && (['tuck', 'jump', 'squat'] as string[]).includes(wrong)) continue;
      const other = film(wrong, { extra: 2600 });
      expect(judge(lead(id), other).points, wrong).toBeLessThan(60);
    }
  });

  it.each(ids)('%s: half the movement and bad timing both cost points', (id) => {
    const good = judge(lead(id), film(id)).points;
    expect(judge(lead(id), film(id, { size: 0.4 })).points).toBeLessThan(good - 10);
    const late = judge(lead(id), film(id, { late: 390 }));
    expect(late.points).toBeLessThan(good - 10);
    expect(hint(late)).toBe('A bit earlier');
    // The same delay from a slow camera is not the player's fault.
    expect(judge(lead(id), film(id, { late: 200 }), 200).points).toBeGreaterThan(good - 8);
  });

  it('wants the mirror image', () => {
    const wrong = film('bends').map(mirror);
    expect(judge(lead('bends'), film('bends')).points - judge(lead('bends'), wrong).points).toBeGreaterThan(50);
    const f = film('jacks')[5];
    expect(mirror(mirror(f)).joints).toEqual(f.joints);
    expect(mirror(f).joints[J.leftWrist * 3]).toBeCloseTo(-f.joints[J.rightWrist * 3], 6);
  });

  it('says nothing about a player who left the picture', () => {
    expect(judge(lead('squat'), []).points).toBe(0);
    expect(judge(lead('squat'), film('squat').slice(0, 9)).late).toBeNull();
  });
});

describe('one AirPod in the hand', () => {
  const swing = (id: StepId, late = 0): HandSample[] => {
    const f = film(id, { fps: 60, late }), times: number[] = [];
    for (let t = f[0].t + 50; t < f.at(-1)!.t - 50; t += 10) times.push(t);
    return turnSpeed(f, J.rightElbow, J.rightWrist, times).map((speed, i) => ({ t: times[i], speed }));
  };
  it('scores a move without any camera', () => {
    const v = judgeHand(lead('jacks'), swing('jacks', 100), 'right')!;
    expect(v.points).toBeGreaterThan(80); expect(Math.abs(v.late! - 100)).toBeLessThan(50);
    expect(judgeHand(lead('jacks'), swing('jacks').map((s) => ({ ...s, speed: 4 })), 'right')!.points).toBe(0);
  });
  it('has no opinion when there is no AirPod, and counts for a quarter beside the camera', () => {
    expect(judgeHand(lead('jacks'), [], 'right')).toBeNull();
    const v = (points: number): Verdict => ({ points, mark: 'good', late: 0, part: null, why: null });
    expect(together(v(80), v(40)).points).toBe(70);
    expect(together(null, v(40)).points).toBe(40);
    expect(together(null, null).points).toBe(0);
  });
});

describe('the last jump', () => {
  it.each([[20, 60], [35, 60], [35, 30], [55, 30]])('reads %i cm at %i frames a second within the error it shows', (cm, fps) => {
    const air = Math.sqrt((8 * cm) / 981), frames: PoseFrame[] = [];
    for (let t = 0; t < 1.6; t += 1 / fps) { const u = t - 0.4137; frames.push({ t: t * 1000, joints: [], footHeight: u > 0 && u < air ? 4.905 * u * (air - u) : 0 }); }
    const j = jumpHeight(frames)!;
    expect(Math.abs(j.cm - cm)).toBeLessThan(Math.min(2, j.error));
  });
  it('is not fooled by a floor that reads too high, or by landing nearer to the camera', () => {
    const air = Math.sqrt((8 * 30) / 981), frames: PoseFrame[] = [];
    for (let t = 0; t < 1.8; t += 1 / 30) { const u = t - 0.6; frames.push({ t: t * 1000, joints: [], footHeight: u <= 0 ? 0.1 : u < air ? 0.1 - 0.055 * (u / air) + 4.905 * u * (air - u) : 0.045 }); }
    const j = jumpHeight(frames)!;
    expect(Math.abs(j.cm - 30)).toBeLessThan(j.error);
  });
  it('reads the coach the way the recording was', () => {
    const f = film('jump', { mirrored: false }), real = Math.max(...f.map((x) => x.footHeight)) * 100, j = jumpHeight(f)!;
    expect(Math.abs(j.cm - real)).toBeLessThan(5);
  });
  it('does not make up a jump', () => { expect(jumpHeight(film('squat'))).toBeNull(); });
});

describe('the tally', () => {
  const v = (points: number, late = 0): Verdict => ({ points, mark: 'good', late, part: null, why: null });
  it('gives stars for the share of all points, and learns how slow the camera is', () => {
    const t = new Tally(4);
    for (const p of [90, 90, 20, 90]) t.add(v(p, 180));
    expect(t.points).toBe(290); expect(t.stars).toBe(2); expect(t.longest).toBe(2); expect(t.run).toBe(1); expect(t.usual).toBe(180);
    expect(new Tally(3).stars).toBe(0);
  });
});
