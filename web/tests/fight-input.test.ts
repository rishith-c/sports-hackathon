import { describe, expect, it } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { FightInput, type Moves } from '../src/fight/input';
import { Fight } from '../src/fight/rules';
import type { FightEvent } from '../src/fight/types';
import { HeadReader } from '../src/head';
import { armsOf, Hitter } from '../src/madeup-hits';
import { J, type PoseFrame } from '../src/types';
import { dice } from './flow-noise';

/** From the sensor to the fight. All punches are made up: no real AirPod and no real camera was used. */
const message = (s: number, speed: number, tilt = 0) => JSON.stringify({
  type: 'motion', timestamp: s, connected: true, sensorLocation: 'right', rotationRate: { x: 0, y: 0, z: (speed * Math.PI) / 180 }, userAcceleration: { x: 0, y: 0, z: 0 },
  gravity: { x: Math.sin((tilt * Math.PI) / 180), y: 0, z: -Math.cos((tilt * Math.PI) / 180) },
});

interface Heard { swings: number[]; sures: { t: number; strength: number }[]; guards: { t: number; on: boolean }[]; dodges: { t: number; lean: number }[] }
/** Runs an AirPod through the bridge's messages, 25 a second and 60 to 110 ms late, as Bluetooth is. */
function airpod(ms: number, speed: (t: number) => number, tilt: (t: number) => number = () => 0, begins = 3000) {
  const reader = new HeadReader(), input = new FightInput(), r = dice(3), heard: Heard = { swings: [], sures: [], guards: [], dodges: [] }, queue: { due: number; text: string }[] = [];
  let now = 0;
  const to: Moves = { swing: () => { heard.swings.push(now); return true; }, sure: (strength) => { heard.sures.push({ t: now, strength }); return true; }, guard: (on) => heard.guards.push({ t: now, on }), dodge: (lean) => { heard.dodges.push({ t: now, lean }); return true; }, walk: () => {} };
  input.begin(to);
  for (; now < ms; now += 5) {
    if (now === begins) input.counts = true;
    if (now % 40 === 0) queue.push({ due: now + 60 + r.next() * 50, text: message(10 + now / 1000, Math.max(0, speed(now) + r.normal() * 6), tilt(now)) });
    while (queue.length && queue[0].due <= now) { const s = reader.read(queue.shift()!.text, now); if (s) input.airpod(s); }
    input.tick(now);
  }
  return { input, heard };
}

describe('one AirPod in the fist', () => {
  it('answers every punch while it is still under way, and knows its strength soon after', () => {
    const h = new Hitter('punch');
    const speeds = [420, 620, 850, 980, 500, 760, 900, 640];
    speeds.forEach((speed, i) => h.hit(4000 + i * 900, { speed }));
    const { input, heard } = airpod(12_000, (t) => h.air(t, 'left').speed);
    const swing = h.truth.map((p) => Math.min(...heard.swings.map((t) => t - p.at).filter((d) => d > -80))), sure = h.truth.map((p) => Math.min(...heard.sures.map((s) => s.t - p.at).filter((d) => d > -80)));
    console.log(`arm goes out ${Math.min(...swing)} to ${Math.max(...swing)} ms after the fastest moment, strength known ${Math.min(...sure)} to ${Math.max(...sure)} ms, strengths ${heard.sures.map((s) => s.strength.toFixed(2)).join(' ')}`);
    expect(heard.swings.length).toBe(speeds.length);
    expect(heard.sures.length).toBe(speeds.length);
    expect(Math.max(...swing)).toBeLessThanOrEqual(200);
    expect(Math.max(...sure)).toBeLessThanOrEqual(240);
    // Faster is harder, in the right order.
    const order = (v: number[]) => v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    expect(order(heard.sures.map((s) => s.strength)).slice(-3).sort()).toEqual(order(speeds).slice(-3).sort());
    expect(input.measured).toMatchObject({ punches: speeds.length, by: 'airpod' });
    expect(input.measured.fastest!).toBeGreaterThan(850);
    expect(input.measured.fastest!).toBeLessThan(1050);
  });

  it('is a guard while the fist is held still and up, and none while it hangs down or moves', () => {
    const h = new Hitter('punch').hit(5000, { speed: 800, back: 260 });
    // Up during the count, a punch at 5 s, up again, and from 8 s on the arm hangs down.
    const { heard } = airpod(10_000, (t) => h.air(t, 'left').speed + (t > 8000 && t < 8300 ? 300 : 0), (t) => (t > 8000 ? 80 : 5));
    const on = heard.guards.filter((g) => g.on).map((g) => g.t), off = heard.guards.filter((g) => !g.on).map((g) => g.t);
    console.log(`guard up at ${on.join(', ')}, down at ${off.join(', ')} ms`);
    expect(on.length).toBe(2);
    // After the punch the fist is still again at about 5.5 s, and the guard is up a quarter of a second later at most.
    expect(on[1]).toBeGreaterThan(5000);
    expect(on[1]).toBeLessThan(6000);
    expect(off[1]).toBeGreaterThan(8000);
    expect(off[1]).toBeLessThan(8300);
  });

  it('counts nothing before the fight, and nothing from a hand that only moves about', () => {
    const early = new Hitter('punch').hit(1000).hit(2000);
    expect(airpod(2900, (t) => early.air(t, 'left').speed).heard.swings).toEqual([]);
    expect(airpod(9000, (t) => 90 + 80 * Math.sin(t / 200)).heard.swings).toEqual([]);
  });

  it('in an ear it is no guard, while the camera sees the player', () => {
    const input = new FightInput(), stand = new Athlete('squat', 0, KEY.stand), guards: boolean[] = [];
    input.begin({ swing: () => true, sure: () => true, guard: (on) => guards.push(on), dodge: () => true, walk() {} });
    const head = (t: number) => ({ t, turn: 8, up: 0, side: 0, pitch: 0, roll: 0, total: 1, bud: null });
    for (let t = 0; t < 4000; t += 40) { if (t === 1000) input.counts = true; input.body(seen({ ...stand.body(t).frame, t })); input.airpod(head(t)); input.tick(t); }
    expect(guards).toEqual([]);
    // Nobody in the picture any more: now the AirPod is all there is.
    for (let t = 4000; t < 6000; t += 40) { input.airpod(head(t)); input.tick(t); }
    expect(guards).toEqual([true]);
  });

  it('a silent AirPod guards nothing', () => {
    const { input, heard } = airpod(4000, () => 0);
    expect(heard.guards.at(-1)?.on).toBe(true);
    input.tick(5000);
    expect(heard.guards.at(-1)?.on).toBe(false);
  });
});

const GUARD = [60, 190, 0, 0] as const;
/** The picture of a body: the same points, seen from the front. x of the picture runs against the player's own left. */
const seen = (f: PoseFrame, shift = 0): PoseFrame => ({ ...f, picture: Array.from({ length: 33 }, (_, i) => [0.9 + (i === J.leftShoulder ? 0.1 : i === J.rightShoulder ? -0.1 : 0) + (i === J.nose ? shift : 0), 0.4, 0.95]).flat() });
function camera(ms: number, body: (t: number) => PoseFrame, begins = 1000) {
  const input = new FightInput(), r = dice(5), heard: Heard & { hands: string[] } = { swings: [], sures: [], guards: [], dodges: [], hands: [] };
  let now = 0;
  input.begin({ swing: (hand, punch, strength) => { heard.swings.push(now); heard.hands.push(`${hand} ${punch} ${strength === null ? 'unsure' : 'sure'}`); return true; }, sure: () => false, guard: (on) => heard.guards.push({ t: now, on }), dodge: (lean) => { heard.dodges.push({ t: now, lean }); return true; }, walk: () => {} });
  for (; now < ms; now += 1000 / 30) {
    if (now >= begins) input.counts = true;
    const f = body(now);
    input.body({ ...f, t: now, joints: f.joints.map((v) => v + r.normal() * 0.006) });
    input.tick(now);
  }
  return { input, heard };
}

describe('the camera', () => {
  const stand = new Athlete('squat', 0, KEY.stand);
  it('sees a jab and a cross at once, with the hand that threw it', () => {
    const h = new Hitter('punch').hit(2000, { punch: 'jab', speed: 850 }).hit(3000, { punch: 'cross', speed: 850 }).hit(4000, { punch: 'jab', speed: 600 });
    const { input, heard } = camera(6000, (t) => seen(h.on({ ...stand.body(t).frame, t })));
    const late = h.truth.map((p) => Math.min(...heard.swings.map((t) => t - p.at).filter((d) => d > -80)));
    console.log(`camera: ${heard.hands.join(', ')}; ${late.map(Math.round).join(', ')} ms after the fastest moment; fastest read ${Math.round(input.measured.fastest ?? 0)} of 850`);
    expect(heard.hands).toEqual(['left jab sure', 'right cross sure', 'left jab sure']);
    expect(Math.max(...late)).toBeLessThanOrEqual(150);
    expect(input.measured).toMatchObject({ punches: 3, by: 'camera' });
  });
  it('is a guard with both hands by the face, and none with one or both of them down', () => {
    const home = (t: number) => { const f = { ...stand.body(t).frame, t }, down = [5, 10, 0, 0] as const; return seen(armsOf(f, t > 4000 ? down : GUARD, t > 3000 ? down : GUARD)); };
    const { heard } = camera(5000, home);
    expect(heard.guards[0]).toMatchObject({ on: true });
    expect(heard.guards[1].on).toBe(false);
    expect(heard.guards[1].t).toBeGreaterThan(2990);
    expect(heard.guards[1].t).toBeLessThan(3200);
    expect(heard.guards.length).toBe(2);
  });
  it('one lean is one dodge, to the side of the mirror, and walking slowly is none', () => {
    const f = (t: number) => ({ ...stand.body(t).frame, t }), lean = camera(6000, (t) => seen(f(t), t > 2000 && t < 2600 ? 0.14 : t > 4000 && t < 4600 ? -0.14 : 0));
    expect(lean.heard.dodges.map((d) => d.lean)).toEqual([-1, 1]);
    expect(camera(9000, (t) => seen(f(t), (t / 9000) * 0.2)).heard.dodges).toEqual([]);
  });
});

it('both sensors on one punch are one punch', () => {
  const input = new FightInput(), h = new Hitter('punch').hit(2000, { punch: 'cross' }), stand = new Athlete('squat', 0, KEY.stand), swings: string[] = [];
  input.begin({ swing: (hand, punch, strength) => { swings.push(`${hand} ${punch} ${strength === null}`); return true; }, sure: () => true, guard() {}, dodge: () => true, walk() {} });
  input.counts = true;
  for (let t = 0; t < 4000; t += 10) {
    if (t % 30 === 0) input.body(seen(h.on({ ...stand.body(t).frame, t })));
    if (t % 40 === 0 && t > 100) { const at = t - 100; input.airpod({ t: at, turn: h.air(at, 'right').speed, up: 0, side: 0, pitch: 0, roll: 0, total: 1, bud: null }); }
  }
  expect(swings.length).toBe(1);
  expect(input.measured).toMatchObject({ punches: 1, by: 'both' });
});

describe('the whole way: a made-up fist fights the bot', () => {
  it('hits him, and harder punches do more', () => {
    const fight = new Fight(0, 4), input = new FightInput(), h = new Hitter('punch'), events: FightEvent[] = [];
    input.begin(fight); fight.count();
    for (let t = 0; t < 30_000 && fight.phase !== 'over'; t += 10) {
      if (fight.phase === 'fight') input.counts = true;
      if (t > 4000 && t > h.end) h.hit(t, { speed: Math.floor(t / 1000) % 2 ? 950 : 480, beat: 800 });
      if (t % 40 === 0) input.airpod({ t, turn: h.air(Math.max(0, t - 80), 'left').speed, up: 0, side: 0, pitch: 0, roll: 0, total: 1, bud: null });
      input.tick(t);
      fight.advance(10);
      events.push(...fight.picture().events);
    }
    const mine = events.flatMap((e) => (e.k === 'hit' && e.hit.by === 'you' && !e.hit.blocked ? [e.hit] : [])), of = (size: string) => mine.filter((x) => x.size === size).map((x) => x.damage), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    console.log(`${mine.length} hits: weak ${mean(of('weak')).toFixed(1)} %, big ${mean(of('big')).toFixed(1)} %`);
    expect(mine.length).toBeGreaterThan(8);
    expect(mean(of('big'))).toBeGreaterThan(mean(of('weak')) * 1.4);
  });
});

it('keys: each has its own rest, Space guards, arrows walk, and they measure nothing', () => {
  const input = new FightInput(), said: string[] = [];
  input.begin({ swing: (hand, punch) => { said.push(`${hand} ${punch}`); return true; }, sure: () => true, guard: (on) => said.push(`guard ${on}`), dodge: () => { said.push('dodge'); return true; }, walk: (way) => said.push(`walk ${way}`) });
  expect(input.key('KeyJ', true, 0)).toBe(true);
  input.counts = true;
  for (const t of [0, 100, 200, 400]) input.key('KeyJ', true, t);
  input.key('Space', true); input.key('Space', true); input.key('Space', false);
  input.key('ArrowLeft', true, 500); input.key('ArrowLeft', false, 600); input.key('ArrowUp', true, 700);
  input.tick(1000);
  expect([input.key('KeyH', true), input.owns('KeyH'), input.owns('Space'), input.owns('KeyK')]).toEqual([false, false, true, true]);
  expect(said).toEqual(['left jab', 'left jab', 'guard true', 'guard false', 'walk -1', 'walk 0', 'dodge']);
  // A second after the last arrow he walks by himself again, and a key that was held when the page lost the keys is up.
  input.tick(1700); input.key('Space', true); input.letGo();
  expect(said.slice(7)).toEqual(['walk null', 'guard true', 'guard false']);
  expect(input.measured).toEqual({ punches: 0, fastest: null, by: null, keys: 2 });
});
