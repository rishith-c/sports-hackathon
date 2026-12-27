import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { GameSpec, type Rep } from '../src/contract';
import { HitCounter, type HitKind } from '../src/hits';
import { armsOf, Hitter, type HitPlan } from '../src/madeup-hits';
import { SPORTS } from '../src/sports';
import type { HandSample, PoseFrame } from '../src/types';
import { dice } from './flow-noise';

type Dice = ReturnType<typeof dice>;
/** What the player wears and what the camera sees. */
type Sensors = 'camera' | 'airpod' | 'both';
/** Every point jumps about by 6 mm from frame to frame, as a tracked one does. */
const shaky = (f: PoseFrame, r: Dice): PoseFrame => ({ ...f, joints: f.joints.map((v) => v + r.normal() * 0.006) });
const hidden = (f: PoseFrame): PoseFrame => ({ ...f, picture: Array.from({ length: 99 }, (_, i) => (i % 3 === 2 && [13, 14, 15, 16].includes((i - 2) / 3) ? 0.1 : 0.9)) });

function run(kind: HitKind, ms: number, body: (t: number) => PoseFrame, hand: (t: number) => HandSample, sensors: Sensors, seed = 1): Rep[] {
  const c = new HitCounter(kind), r = dice(seed), reps: Rep[] = [];
  let air = 1000;
  for (let t = 1000; t < 1000 + ms; t += 1000 / 30) {
    // Bluetooth is late, by about a tenth of a second.
    if (sensors !== 'camera') for (; air < t - 110; air += 40) { const s = hand(air); c.air({ t: s.t, turn: Math.abs(s.speed + r.normal() * 5) }); }
    const f = shaky(body(t), r), rep = c.push(sensors === 'airpod' ? hidden(f) : f);
    if (rep) reps.push(rep);
  }
  return reps;
}

function hits(kind: HitKind, plans: Partial<HitPlan>[], sensors: Sensors, seed = 1) {
  const h = new Hitter(kind), stand = new Athlete('squat', 0, KEY.stand);
  let at = 2000;
  for (const p of plans) { h.hit(at, p); at = h.end + 10; }
  return { reps: run(kind, at + 500, (t) => armsOf(stand.body(t).frame, h.pose(t)), (t) => h.air(t), sensors, seed), truth: h.truth };
}

const SENSORS: Sensors[] = ['camera', 'airpod', 'both'];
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
      const reps = run(kind, 14_000, (t) => armsOf(walker.body(t).frame, { upper: fore(t) * 0.8, fore: fore(t) }, { upper: 30 - fore(t), fore: 40 - fore(t) }), (t) => ({ t, speed: Math.abs(fore(t + 2) - fore(t - 2)) * 250 }), sensors);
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
      const { reps } = hits('punch', plans, s);
      expect(reps.map((r) => r.elbowAngle! >= 150)).toEqual([true, false, true, true]);
      expect(reps.map((r) => r.guardMs! <= 500)).toEqual([true, true, false, true]);
    }
    expect(hits('punch', plans, 'airpod').reps.every((r) => r.elbowAngle === null && r.guardMs === null && r.handSpeed! > 400)).toBe(true);
  });

  it('listens to the camera when the AirPod is not on the hand that hits', () => {
    const h = new Hitter('dink').hit(3000), stand = new Athlete('squat', 0, KEY.stand);
    const reps = run('dink', 5000, (t) => armsOf(stand.body(t).frame, h.pose(t)), (t) => ({ t, speed: 12 }), 'both');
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
