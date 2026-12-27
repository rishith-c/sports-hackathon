import { Athlete, KEY, shift, GOOD_JUMP, type JumpPlan, type JumpTruth } from '../../mobile/src/flow/athlete';
import type { Place } from '../src/contract';
import { airFlight, JumpFinder, measureJump } from '../src/jump';
import { joint } from '../src/analysis';
import { J, type PoseFrame } from '../src/types';
import { dice, film, listen, type Camera, type Dice } from './flow-noise';

export type Kind = 'broadjump' | 'highjump';

/** A jump nobody has seen before: height, depth, arms and landing all drawn at random. */
export function randomPlan(kind: Kind, d: Dice): JumpPlan {
  const g = GOOD_JUMP[kind], far = kind === 'broadjump';
  return {
    ...g, flightMs: far ? d.between(360, 560) : d.between(380, 680), speed: far ? d.between(1.6, 3.2) : 0, low: d.between(75, 125), extend: d.between(150, 175),
    land: d.between(80, 140), tuck: far ? d.between(20, 70) : d.between(0, 35), arms: d.between(15, 85), downMs: d.between(450, 900),
  };
}

const bend = (f: PoseFrame, a: number, b: number, c: number) => {
  const [x, y, z] = [a, b, c].map((i) => joint(f, i)), u = x.map((v, i) => v - y[i]), w = z.map((v, i) => v - y[i]);
  return (Math.acos(Math.max(-1, Math.min(1, u.reduce((s, v, i) => s + v * w[i], 0) / Math.hypot(...u) / Math.hypot(...w)))) * 180) / Math.PI;
};

/** What the numbers should be, read from the made-up athlete without any noise. */
export function truthOf(a: Athlete, t: JumpTruth) {
  const knee = (at: number) => bend(a.body(at).frame, J.rightHip, J.rightKnee, J.rightAnkle);
  const range = (from: number, to: number) => { const v: number[] = []; for (let x = from; x <= to; x += 2) v.push(knee(x)); return v; };
  return {
    lowAngle: Math.min(...range(t.start, t.takeoff)), extendAngle: knee(t.takeoff), landAngle: Math.min(...range(t.landed, t.landed + 600)),
    // Upper arm and forearm together, as it is measured: the elbow is bent a little.
    armSwing: t.arms - 4.6,
    takeoffAngle: t.takeoffAngle, downMs: t.bottom - t.start, upMs: t.takeoff - t.bottom, flightMs: t.landed - t.takeoff,
    heightCm: (9.81 * ((t.landed - t.takeoff) / 1000) ** 2) / 8 * 100, distanceCm: t.distanceCm,
  };
}

export function oneJump(kind: Kind, camera: Camera, seed: number, place: Place = 'waist') {
  const d = dice(seed), a = new Athlete(kind, 0).to(null, 1500).jump(randomPlan(kind, d)).to(null, 900), t = a.jumps[0];
  const { frames, seen } = film(a, 0, a.end, camera, d), air = listen(a, 0, a.end, place, d);
  return { a, t, truth: truthOf(a, t), frames, seen, air };
}

export function measureAll(kind: Kind, camera: Camera, count: number, seed = 1000, withContact = false) {
  const errors: Record<string, number[]> = {}, note = (k: string, v: number) => (errors[k] ??= []).push(v);
  let missed = 0, unmeasured = 0, inside = 0;
  for (let i = 0; i < count; i++) {
    const j = oneJump(kind, camera, seed + i), finder = new JumpFinder();
    let found = 0;
    j.frames.forEach((f, n) => { if (finder.push(f, j.seen[n])) found++; });
    if (found !== 1) missed++;
    // The phone finds both moments in its fast film. Its real clips so far say 12 ms at 240 frames a second and 17 ms at 30.
    const off = withContact ? 11 + 170 / camera.fps : 0, e = dice(seed + i + 77);
    const contact = withContact ? { takeoff: j.t.takeoff + e.between(-off, off), land: j.t.landed + e.between(-off, off), offMs: off } : null;
    const c = measureJump({ exercise: kind, n: 1, frames: j.frames, seen: j.seen, contact, bodyHeightCm: 178.5, scaled: true });
    if (!c) { unmeasured++; continue; }
    note('takeoff', c.takeoff - j.t.takeoff); note('land', c.land - j.t.landed);
    if (Math.abs(c.rep.heightCm! - j.truth.heightCm) <= c.heightError!) inside++;
    note('promised', c.heightError!);
    for (const [k, v] of Object.entries(j.truth)) { const m = (c.rep as unknown as Record<string, number | null>)[k]; if (m != null) note(k, m - v); else if (!(kind === 'highjump' && (k === 'distanceCm' || k === 'takeoffAngle'))) note(`${k} null`, 1); }
  }
  return { errors, missed, unmeasured, inside };
}

export function measureAir(kind: Kind, place: Place, count: number, seed = 5000, hz = 50) {
  const errors: number[] = [];
  let none = 0;
  for (let i = 0; i < count; i++) {
    const d = dice(seed + i), a = new Athlete(kind, 0).to(null, 1500).jump(randomPlan(kind, d)).to(null, 900), t = a.jumps[0];
    const f = airFlight(listen(a, 0, a.end, place, d, hz));
    if (f) errors.push(f.land - f.takeoff - (t.landed - t.takeoff)); else none++;
  }
  return { errors, none };
}

/** Everything people do that is not a jump. */
export const NOT_JUMPS: Record<string, (a: Athlete, d: Dice) => Athlete> = {
  walking: (a) => a.walk(2.5).to(null, 600).walk(-2.5).to(null, 600),
  'bending down': (a, d) => a.bendDown(d.between(1100, 2400)).to(null, 700).bendDown(d.between(1100, 2400)).to(null, 700),
  hopping: (a, d) => { for (let i = 0; i < 4; i++) a.jump({ flightMs: d.between(110, 200), speed: a.exercise === 'broadjump' ? 1 : 0, low: 145, tuck: 10, arms: 5, downMs: 260, land: 145 }); return a.to(null, 700); },
  squatting: (a, d) => { for (let i = 0; i < 2; i++) { const s = a.top; a.to(shift(squatPose, s.ankle[0] - squatPose.ankle[0]), d.between(500, 1100)).to(shift(KEY.stand, s.ankle[0] - KEY.stand.ankle[0]), d.between(400, 900)); } return a.to(null, 700); },
  'picking up the phone': (a) => a.walk(1.5).bendDown(1500).to(null, 1500),
};
import { squat } from '../../mobile/src/flow/athlete';
const squatPose = squat(85);

export function falseJumps(what: string, kind: Kind, camera: Camera, count: number, place: Place = 'waist', seed = 9000) {
  let camera_ = 0, air_ = 0, seconds = 0;
  for (let i = 0; i < count; i++) {
    const d = dice(seed + i), a = NOT_JUMPS[what](new Athlete(kind, 0).to(null, 1200), d);
    // Picking up the phone moves the whole picture, so everybody in it seems to fly.
    const from = a.end - 1500, jolt = what === 'picking up the phone' ? (t: number, f: PoseFrame) => {
      if (t < from) return;
      const u = (t - from) / 1500, up = 0.5 * Math.sin(u * 7) + u, turn = 0.8 * Math.sin(u * 5);
      for (let k = 0; k < 33; k++) { const x = f.joints[k * 3], y = f.joints[k * 3 + 1]; f.joints[k * 3] = x * Math.cos(turn) - y * Math.sin(turn); f.joints[k * 3 + 1] = x * Math.sin(turn) + y * Math.cos(turn) - up; }
    } : undefined;
    const { frames, seen } = film(a, 0, a.end, camera, d, jolt), finder = new JumpFinder();
    frames.forEach((f, n) => { if (finder.push(f, seen[n])) camera_++; });
    if (airFlight(listen(a, 0, a.end, place, d))) air_++;
    seconds += a.end / 1000;
  }
  return { camera: camera_, air: air_, seconds: Math.round(seconds) };
}
