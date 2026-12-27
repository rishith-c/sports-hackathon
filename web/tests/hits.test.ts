import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { PICKLEBALL } from '../src/cloud/pickle-moves';
import { GameSpec, type Rep } from '../src/contract';
import { HitCounter, type HitKind, type HitOptions, rally } from '../src/hits';
import { armsOf, Hitter, type ArmPose, type HitPlan } from '../src/madeup-hits';
import { Session } from '../src/app';
import { SPORTS } from '../src/sports';
import type { HandSample, PoseFrame } from '../src/types';
import { dice } from './flow-noise';

let clock = 0;
type Dice = ReturnType<typeof dice>;
/** What the player wears and what the camera sees. */
type Sensors = 'camera' | 'airpod' | 'both';
/** Every point jumps about by 6 mm from frame to frame, as a tracked one does. */
const shaky = (f: PoseFrame, r: Dice): PoseFrame => ({ ...f, joints: f.joints.map((v) => v + r.normal() * 0.006) });
const hidden = (f: PoseFrame): PoseFrame => ({ ...f, picture: Array.from({ length: 99 }, (_, i) => (i % 3 === 2 && [13, 14, 15, 16].includes((i - 2) / 3) ? 0.1 : 0.9)) });

function run(kind: HitKind, ms: number, body: (t: number) => PoseFrame, hand: (t: number) => HandSample, sensors: Sensors, seed = 1, o: HitOptions = {}): Rep[] {
  const c = new HitCounter(kind, o), r = dice(seed), reps: Rep[] = [];
  let air = 1000;
  for (let t = 1000; t < 1000 + ms; t += 1000 / 30) {
    clock = t;
    // Bluetooth is late, by about a tenth of a second.
    if (sensors !== 'camera') for (; air < t - 110; air += 40) { const s = hand(air); c.air({ t: s.t, turn: Math.abs(s.speed + r.normal() * 5) }); }
    const f = shaky(body(t), r), rep = c.push(sensors === 'airpod' ? hidden(f) : f);
    if (rep) reps.push(rep);
  }
  return reps;
}

function hits(kind: HitKind, plans: Partial<HitPlan>[], sensors: Sensors, seed = 1, o: HitOptions = {}) {
  const h = new Hitter(kind), stand = new Athlete('squat', 0, KEY.stand);
  let at = 2000;
  for (const p of plans) { h.hit(at, p); at = h.end + 10; }
  return { reps: run(kind, at + 500, (t) => h.on(stand.body(t).frame), (t) => h.air(t, kind === 'punch' ? 'left' : 'right'), sensors, seed, o), truth: h.truth };
}

const swung = (deg: number): ArmPose => [deg * 0.8, deg, 0, 0];
const SENSORS: Sensors[] = ['camera', 'airpod', 'both'];
describe('a game with the AirPod alone, and nobody in the picture', () => {
  for (const lesson of SPORTS.flatMap((u) => u.lessons)) it(lesson.title, () => {
    const called: string[] = [], landed: number[] = [], kind = lesson.spec.exercise as HitKind, h = new Hitter(kind);
    const session = new Session({ lessons: [lesson], save() {}, onHit: (x) => landed.push(x.t), onCall: (c) => { called.push(c.words); h.hit(c.t + 400, { beat: 700 }); if (c.words === 'Punch twice') h.hit(h.end, { beat: 700 }); } });
    session.choose(lesson.id);
    session.start();
    for (let t = 1000; t < 90_000 && session.state.phase !== 'result'; t += 40) {
      if (session.state.phase === 'playing' && !lesson.spec.calls && t > h.end) h.hit(t);
      const s = h.air(t, kind === 'punch' ? 'left' : 'right');
      session.head({ t, turn: s.speed, up: 0, side: 0, pitch: 0, roll: 0 });
      session.tick(t);
    }
    const s = session.state;
    if (s.phase !== 'result') throw new Error(`${s.phase} ${s.message}`);
    expect(s.reps.length).toBe(lesson.spec.repsPerSet);
    expect(h.count - s.reps.length).toBeLessThanOrEqual(1);
    expect(landed.length - s.reps.length).toBeLessThanOrEqual(1);
    expect(s.reps.every((r) => r.seenBy === 'airpods' && r.punch === null && r.elbowAngle === null)).toBe(true);
    // Only the camera sees the arm itself, but the hand alone gives enough for stars.
    expect([s.earned.measured, s.earned.stars, s.nothing]).toEqual([true, 3, null]);
    if (lesson.spec.calls) expect(new Set(called)).toEqual(new Set(['Punch', 'Punch twice']));
  });
});

describe('hits', () => {
  for (const s of SENSORS) {
    it(`counts every soft shot, ${s}`, () => {
      for (const [seed, speed] of [s === 'camera' ? 180 : 150, 200, 260, 340, 480, 700].entries()) {
        const { reps, truth } = hits('dink', Array(12).fill({ speed, beat: seed ? 1700 + 60 * seed : 2600 }), s, seed + 1);
        expect(reps.length, `${speed}`).toBe(12);
        reps.forEach((r, i) => { expect(Math.abs(r.bottom - truth[i].at)).toBeLessThan(120); expect(r.seenBy).toBe(s === 'camera' ? 'camera' : 'airpods'); });
      }
    });
    it(`counts every punch once, also when the hand comes back late, ${s}`, () => {
      for (const [seed, plan] of ([{ speed: 500 }, { speed: 850 }, { speed: 1300 }, { speed: 850, beat: 620 }, { speed: 700, back: 700, beat: 1300 }, { speed: 600, reach: 130 }] as Partial<HitPlan>[]).entries()) {
        expect(hits('punch', Array(12).fill(plan), s, seed + 1).reps.length, JSON.stringify(plan)).toBe(12);
      }
    });
  }

  it('standing and walking are not hits, with the camera and with the AirPod', () => {
    // Walking swings the forearm 22 to 35 degrees each way, about once a second, and it never rests.
    const wrong: string[] = [];
    for (const kind of ['dink', 'punch'] as const) for (const swing of [0, 22, 35]) for (const pace of [900, 1050, 1300]) for (const sensors of SENSORS) {
      const on = (t: number) => Math.max(0, Math.min(1, (t - 3000) / 600, (13_000 - t) / 600)), fore = (t: number) => 15 + swing * on(t) * Math.sin((t * 2 * Math.PI) / pace);
      const walker = new Athlete('squat', 0, KEY.stand).until(3000);
      if (swing) walker.walk(6, 10_000);
      const reps = run(kind, 14_000, (t) => armsOf(walker.body(t).frame, swung(fore(t)), swung(30 - fore(t))), (t) => ({ t, speed: Math.abs(fore(t + 2) - fore(t - 2)) * 250 }), sensors);
      if (reps.length) wrong.push(`${kind} ${swing} ${pace} ${sensors}: ${reps.length}`);
    }
    expect(wrong).toEqual([]);
  }, 20_000);

  it('says how far a shot is from the usual one, and off the beat', () => {
    const plans: Partial<HitPlan>[] = [{}, {}, {}, { speed: 420 }, {}, { beat: 3200 }, {}, {}];
    for (const s of SENSORS) {
      const { reps } = hits('dink', plans, s);
      expect(reps.map((r) => r.speedOff === null ? null : r.speedOff! > 25)).toEqual([null, false, false, true, false, false, false, false]);
      expect(reps.map((r) => r.beatOff === null ? null : r.beatOff! > 25)).toEqual([null, null, false, false, false, false, true, false]);
    }
  });

  it('sees a bent arm and a hand that stays out, and says nothing about them without a picture of the arm', () => {
    const plans: Partial<HitPlan>[] = [{ beat: 1200 }, { reach: 125, beat: 1200 }, { back: 1300, beat: 1800 }, { beat: 1200 }];
    for (const s of ['camera', 'both'] as const) {
      const { reps } = hits('punch', plans, s, 1, { guard: true });
      expect(reps.map((r) => r.elbowAngle! >= 150)).toEqual([true, false, true, true]);
      expect(reps.map((r) => r.guardMs! <= 500)).toEqual([true, true, false, true]);
    }
    expect(hits('punch', plans, 'airpod').reps.every((r) => r.elbowAngle === null && r.guardMs === null && r.handSpeed! > 400)).toBe(true);
  });

  it('tells jab, cross and hook apart, also one right after the other', () => {
    const one: Partial<HitPlan>[] = (['jab', 'cross', 'hook', 'jab', 'cross', 'jab', 'cross', 'hook'] as const).map((punch, i) => ({ punch, beat: i < 3 ? 900 : 330 }));
    for (const s of ['camera', 'both'] as const) for (let seed = 1; seed < 9; seed++) {
      const { reps, truth } = hits('punch', one, s, seed);
      expect(reps.map((r) => r.punch), `${s} ${seed}`).toEqual(one.map((p) => p.punch));
      expect(reps.map((r) => r.hand)).toEqual(truth.map((h) => h.hand));
    }
  });

  it('answers a hit within a tenth of a second of the data', () => {
    const late: string[] = [];
    for (const kind of ['dink', 'punch'] as const) for (const s of ['camera', 'airpod'] as const) for (const speed of kind === 'dink' ? [200, 260, 400] : [600, 850, 1200]) {
      const said: number[] = [], { truth } = hits(kind, Array(8).fill({ speed, beat: 2200 }), s, 3, { onHit: () => said.push(clock) });
      expect(said.length, `${kind} ${s} ${speed}`).toBe(8);
      // The AirPod's data is given 110 ms late in this test. That is Bluetooth, not the counter.
      const by = said.map((t, i) => t - truth[i].at - (s === 'airpod' ? 110 : 0));
      late.push(`${kind} ${s} ${speed}: ${Math.round(Math.min(...by))} to ${Math.round(Math.max(...by))} ms`);
      expect(Math.max(...by), late.join('\n')).toBeLessThanOrEqual(100);
    }
    console.log(late.join('\n'));
  });

  it('counts the dink that the athlete on screen shows', () => {
    const { dink } = PICKLEBALL, reps = run('dink', dink.length * 6, (t) => ({ ...dink.pose((t - 1000) % dink.length), t }), (t) => ({ t, speed: 0 }), 'camera');
    expect(reps.length).toBe(6);
    reps.forEach((r, i) => expect(Math.abs(r.bottom - 1000 - i * dink.length - dink.hit)).toBeLessThan(150));
  });

  it('gives the beat of a rally', () => {
    const { reps } = hits('dink', Array(8).fill({ beat: 2000 }), 'both'), beat = rally(reps)!;
    expect(beat.perMinute).toBeCloseTo(30, 0);
    expect(beat.off).toBeLessThan(6);
    expect(rally(reps.slice(0, 2))).toBeNull();
  });

  it('listens to the camera when the AirPod is not on the hand that hits', () => {
    const h = new Hitter('dink').hit(3000), stand = new Athlete('squat', 0, KEY.stand);
    const reps = run('dink', 5000, (t) => h.on(stand.body(t).frame), (t) => ({ t, speed: 12 }), 'both');
    expect(reps.map((r) => r.seenBy)).toEqual(['camera']);
  });

  it('has two units whose games the contract accepts', () => {
    expect(SPORTS.map((u) => u.title)).toEqual(['Pickleball', 'Boxing']);
    for (const l of SPORTS.flatMap((u) => u.lessons)) {
      expect(GameSpec.safeParse(l.spec).success, l.id).toBe(true);
      expect(l.spec.rules.reduce((a, r) => a + r.points, 0)).toBe(100);
      for (const r of l.spec.rules) expect(r.cue.split(' ').length).toBeLessThanOrEqual(8);
    }
  });
});
