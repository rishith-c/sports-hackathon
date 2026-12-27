import { describe, expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { Balance } from '../src/air/balance';
import { AirJumps, airJump, joinHeights } from '../src/air/jump';
import { YesNo } from '../src/air/nod';
import { StepRate } from '../src/air/steps';
import { HeadReader, type AirSample } from '../src/head';
import { dice, listen, spread, type Dice } from './flow-noise';
import { NOT_JUMPS, randomPlan, type Kind } from './jump.study';

/**
 * Made-up signals at the 25 readings a second that real AirPods send, with noise, lost readings and Bluetooth bursts. They show
 * that the code holds together. No number here was checked on a person.
 */
const HZ = 25;

/** A head that does what it is told: angles in degrees, `up` and `side` in g, everything a function of milliseconds. */
interface Head { nod?(t: number): number; shake?(t: number): number; tip?(t: number): number; up?(t: number): number; side?(t: number): number; bud?(t: number): 'left' | 'right' }
function wear(h: Head, ms: number, d: Dice, lost = 0.04): AirSample[] {
  // Each reading as it comes out: the reader itself keeps only the last 20 seconds.
  const r = new HeadReader(), out: AirSample[] = [], rad = Math.PI / 180, rate = (f: Head['nod'], t: number) => (f ? ((f(t + 4) - f(t - 4)) / 8) * 1000 * rad : 0);
  for (let i = 0, t = d.between(0, 40); t < ms; i++, t += 1000 / HZ) {
    if (d.next() < lost) continue;
    const p = ((h.nod?.(t) ?? 0) + d.normal() * 0.3) * rad, q = ((h.tip?.(t) ?? 0) + d.normal() * 0.3) * rad, up = (h.up?.(t) ?? 0) + d.normal() * 0.02;
    const g = [Math.sin(q), -Math.cos(q) * Math.sin(p), -Math.cos(q) * Math.cos(p)], yaw = rate(h.shake, t);
    const w = [g[0] * yaw + rate(h.nod, t), g[1] * yaw + rate(h.tip, t), g[2] * yaw].map((v) => v + d.normal() * 0.03);
    const a = g.map((v, k) => v * up + (k === 0 ? (h.side?.(t) ?? 0) : 0) + d.normal() * 0.015), v = ([x, y, z]: number[]) => ({ x, y, z });
    const got = r.read(JSON.stringify({ type: 'motion', timestamp: 50 + t / 1000, sensorLocation: h.bud?.(t) ?? 'right', gravity: v(g), userAcceleration: v(a), rotationRate: v(w) }), t + (i % 4) * 40);
    if (got) out.push(got);
  }
  return out;
}
/** Swinging `size` degrees to each side, `times` whole swings a second, between two moments. */
const swing = (size: number, times: number, from: number, to: number) => (t: number) => (t < from || t > to ? 0 : size * Math.sin(((t - from) / 1000) * times * 2 * Math.PI));
const answer = (s: AirSample[], from = 500) => { const q = new YesNo(); q.begin(from); const out: string[] = []; for (const x of s) { const a = q.push(x); if (a) out.push(a); } return out; };

const fly = (kind: Kind, seed: number, place: 'ears' | 'waist' = 'ears') => {
  const d = dice(seed), a = new Athlete(kind, 0).to(null, 1500).jump(randomPlan(kind, d)).to(null, 900), t = a.jumps[0];
  return { t, truth: ((9.81 * ((t.landed - t.takeoff) / 1000) ** 2) / 8) * 100, air: listen(a, 0, a.end, place, d, HZ) };
};

describe('a jump, by free fall', () => {
  it.each(['highjump', 'broadjump'] as const)('%s: finds nearly all, inside the error it promises', (kind) => {
    const off: number[] = []; let missed = 0, inside = 0, live = 0;
    for (let i = 0; i < 60; i++) {
      const { air, truth } = fly(kind, 300 + i), j = airJump(air), w = new AirJumps();
      live += air.filter((s) => w.push(s)).length;
      if (!j) { missed++; continue; }
      off.push(j.heightCm - truth);
      if (Math.abs(j.heightCm - truth) <= j.errorCm) inside++;
    }
    expect(missed).toBeLessThanOrEqual(3);
    expect(live).toBe(60 - missed);
    expect(inside / off.length).toBeGreaterThan(0.9);
    expect(Math.abs(spread(off).mean)).toBeLessThan(2);
  });

  it('does not call other things a jump', () => {
    for (const what of Object.keys(NOT_JUMPS)) for (let i = 0; i < 8; i++) {
      const d = dice(900 + i), a = NOT_JUMPS[what](new Athlete('highjump', 0).to(null, 1200), d), w = new AirJumps();
      expect(listen(a, 0, a.end, 'ears', d, HZ).filter((s) => w.push(s)).length, what).toBe(0);
    }
  });

  it('is not fooled by an AirPod that falls out, or that is being changed', () => {
    const d = dice(4), fall = (t: number) => (t > 1000 && t < 1400 ? -1 : t >= 1400 && t < 1450 ? 4 : 0);
    expect(airJump(wear({ up: fall }, 3000, d))).toBeNull();
    const { air } = fly('highjump', 301), top = air.findIndex((s) => s.total < 0.3) + 3;
    expect(airJump(air)).not.toBeNull();
    expect(airJump(air.map((s, i) => ({ ...s, bud: i < top ? 'right' : 'left' })))).toBeNull();
    expect(airJump(air.filter((_, i) => i < top - 1 || i > top + 2))).toBeNull();
    expect(airJump([])).toBeNull();
  });

  // At 25 readings a second a hard hit can fall between two of them: about half of the stiff landings are not called hard.
  // So "hard" can be believed, and "soft" is no praise.
  it('never calls a deep, soft landing hard', () => {
    const count = (land: number) => { const n = { soft: 0, medium: 0, hard: 0 }; for (let i = 0; i < 40; i++) { const d = dice(8000 + i), a = new Athlete('highjump', 0).to(null, 1500).jump({ land, flightMs: d.between(400, 640) }).to(null, 900), l = airJump(listen(a, 0, a.end, 'ears', d, HZ))?.landing; if (l) n[l.level]++; } return n; };
    const deep = count(85), stiff = count(150);
    expect(deep.hard).toBe(0);
    expect(stiff.hard).toBeGreaterThan(12);
  });
});

describe('camera and AirPods together', () => {
  const camera = { heightCm: 30, errorCm: 2 };
  it('counts the more certain one more, and never promises less than the method allows', () => {
    const j = joinHeights(camera, { heightCm: 34, errorCm: 5 })!;
    expect(j).toMatchObject({ from: 'both', agree: true });
    expect(j.heightCm).toBeGreaterThan(30);
    expect(j.heightCm).toBeLessThan(31);
    expect(j.errorCm).toBeGreaterThan(1.5);
  });
  it('says so when they disagree, and makes no average', () => {
    expect(joinHeights(camera, { heightCm: 42, errorCm: 5 })).toMatchObject({ heightCm: 30, errorCm: 12, from: 'camera', agree: false, words: 'Camera 30 cm, AirPods 42 cm. They disagree.' });
  });
  it('works with only one of them, and with none', () => {
    expect(joinHeights(null, { heightCm: 34, errorCm: 5 })).toMatchObject({ heightCm: 34, from: 'airpods', agree: null });
    expect(joinHeights(camera, null)).toMatchObject({ heightCm: 30, from: 'camera', agree: null });
    expect(joinHeights(null, null)).toBeNull();
  });
});

describe('yes and no with the head', () => {
  it('hears nods and shakes of many sizes and speeds, once', () => {
    let yes = 0, no = 0; const wrong: string[] = [];
    for (let i = 0; i < 80; i++) {
      const d = dice(50 + i), times = d.between(1.2, 2.8), n = answer(wear({ nod: swing(d.between(6, 15), times, 1000, 1000 + 2000 / times) }, 4000, d)), s = answer(wear({ shake: swing(d.between(10, 30), times, 1000, 1000 + 2000 / times) }, 4000, d));
      if (n.length === 1 && n[0] === 'yes') yes++; else if (n.length) wrong.push(`nod ${n}`);
      if (s.length === 1 && s[0] === 'no') no++; else if (s.length) wrong.push(`shake ${s}`);
    }
    expect(wrong).toEqual([]);
    expect(yes).toBeGreaterThanOrEqual(76);
    expect(no).toBeGreaterThanOrEqual(76);
  });

  it('does not take other movements for an answer', () => {
    const once = (size: number, from: number, ms: number) => (t: number) => (t < from || t > from + ms ? 0 : size * Math.sin(((t - from) / ms) * Math.PI) ** 2);
    const others: Record<string, (d: Dice) => Head> = {
      still: () => ({}),
      'looking at the floor once': (d) => ({ nod: once(-40, 1000, d.between(700, 2000)) }),
      'one nod': (d) => ({ nod: once(-15, 1000, d.between(350, 700)) }),
      'looking over at a friend': (d) => ({ shake: once(60, 1000, d.between(700, 2000)) }),
      'looking around slowly': () => ({ shake: swing(45, 0.35, 800, 6000) }),
      walking: (d) => ({ nod: swing(3, 1.9, 0, 6000), shake: swing(5, 0.95, 0, 6000), up: swing(0.3, d.between(1.7, 2.1), 0, 6000) }),
      'running on the spot': (d) => ({ nod: swing(8, d.between(2.4, 3), 0, 6000), up: swing(1, 2.7, 0, 6000) }),
      'sitting down': () => ({ nod: once(-30, 1000, 1500), up: swing(0.35, 0.7, 1000, 2400) }),
      'taking an AirPod out': (d) => ({ nod: swing(50, d.between(1, 1.8), 1000, 2600), tip: swing(45, 1.3, 1000, 2600), shake: swing(60, 1.1, 1000, 2600) }),
      'changing ears in the middle of a nod': () => ({ nod: swing(12, 2, 1000, 1700), bud: (t) => (t < 1400 ? 'right' : 'left') }),
    };
    for (const [what, make] of Object.entries(others)) for (let i = 0; i < 25; i++) { const d = dice(700 + i); expect(answer(wear(make(d), 6000, d)), what).toEqual([]); }
  });

  it('listens only while a question is open', () => {
    const s = wear({ nod: swing(12, 2, 1000, 2000) }, 4000, dice(3)), q = new YesNo();
    expect(s.map((x) => q.push(x)).filter(Boolean)).toEqual([]);
    expect(answer(s, 2100)).toEqual([]);
  });
});

describe('balance on one leg', () => {
  const play = (h: Head, ms = 26_000, seed = 5) => { const b = new Balance(); for (const s of wear(h, ms, dice(seed))) b.push(s); return b.state; };
  const sway = (deg: number): Head => ({ nod: (t) => 12 + deg * Math.sin(t / 700), tip: (t) => deg * Math.cos(t / 700) });

  it('measures the sway in degrees over twenty seconds, however the head is held', () => {
    for (const deg of [1, 3, 6]) { const r = play(sway(deg)); expect(r).toMatchObject({ phase: 'done', seconds: 20, why: null }); expect(Math.abs(r.sway! - deg)).toBeLessThan(0.5); }
  });

  it('stops when the player walks off, sits down, falls or takes the AirPods out', () => {
    expect(play({ up: (t) => (t > 8000 ? 0.3 * Math.sin(t / 80) : 0) })).toMatchObject({ phase: 'stopped', why: 'moved' });
    expect(play({ nod: (t) => (t > 8000 ? -35 * Math.min(1, (t - 8000) / 800) : 0) })).toMatchObject({ phase: 'stopped', why: 'moved' });
    expect(play({ bud: (t) => (t < 9000 ? 'left' : 'right') })).toMatchObject({ phase: 'stopped', why: 'lost' });
    const b = new Balance();
    for (const s of wear(sway(2), 26_000, dice(6))) if (s.t < 9000 || s.t > 10_500) b.push(s);
    expect(b.state).toMatchObject({ phase: 'stopped', why: 'lost' });
    expect(b.state.seconds).toBeLessThan(7);
  });

  it('lets the camera say that the foot came down', () => {
    const b = new Balance(), a = new Athlete('highjump', 0).to(null, 100);
    for (const s of wear(sway(2), 26_000, dice(7))) {
      b.push(s);
      const f = a.body(0).frame, joints = f.joints.slice();
      if (s.t < 10_000) joints[27 * 3 + 1] += 0.3;
      b.see({ ...f, t: s.t, joints });
    }
    expect(b.state).toMatchObject({ phase: 'stopped', why: 'foot' });
    expect(b.state.seconds).toBeGreaterThan(6.5);
    expect(b.state.seconds).toBeLessThan(8.5);
  });
});

describe('running on the spot', () => {
  /** Two feet that are not alike, with a hard hit each time. */
  const run = (perMinute: number, limp = 0.2): Head => ({ up: (t) => { const n = (t / 60_000) * perMinute, x = n % 1; return (Math.floor(n) % 2 ? 1 : 1 - limp) * (x < 0.4 ? 1.9 * Math.sin((x / 0.4) * Math.PI) : -0.8); } });
  const rates = (h: Head, seed: number, ms = 8000) => { const r = new StepRate(); return wear(h, ms, dice(seed)).map((s) => r.push(s)).filter((v): v is number => v !== null); };

  it('counts steps a minute', () => {
    const off: number[] = [];
    for (let i = 0; i < 40; i++) { const d = dice(60 + i), want = d.between(135, 220), got = rates(run(want, d.between(0, 0.35)), i); expect(got.length, `${want}`).toBeGreaterThan(50); off.push(...got.map((g) => g - want)); }
    expect(spread(off).p95).toBeLessThan(4);
  });

  it('stays quiet for everything else', () => {
    expect(rates({}, 1)).toEqual([]);
    expect(rates({ up: (t) => 0.22 * Math.sin((t / 1000) * 1.9 * 2 * Math.PI) }, 2)).toEqual([]);
    expect(rates({ up: (t) => 0.35 * Math.sin((t / 1000) * 0.5 * 2 * Math.PI) }, 3)).toEqual([]);
    for (const what of Object.keys(NOT_JUMPS)) { const d = dice(33), a = NOT_JUMPS[what](new Athlete('highjump', 0).to(null, 1200), d), r = new StepRate(); if (what !== 'hopping') expect(listen(a, 0, a.end, 'ears', d, HZ).filter((s) => r.push(s)).length, what).toBe(0); }
  });
});
