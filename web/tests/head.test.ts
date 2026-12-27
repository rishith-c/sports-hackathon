import { describe, expect, it } from 'vitest';
import { HeadReader, tiltBetween } from '../src/head';

type V = [number, number, number];
const packet = (s: number, gravity: V, acc: V, turn: V = [0, 0, 0]) => {
  const v = ([x, y, z]: V) => ({ x, y, z });
  return JSON.stringify({ type: 'motion', timestamp: s, gravity: v(gravity), userAcceleration: v(acc), rotationRate: v(turn) });
};

describe('HeadReader', () => {
  it('measures up against gravity, whichever way the head points', () => {
    // Pushed up: the AirPod feels heavier, so Apple's userAcceleration points the same way as gravity.
    const upright = new HeadReader().read(packet(1, [0, 0, -1], [0, 0, -0.3]), 0)!;
    expect(upright.up).toBeCloseTo(0.3, 6);
    expect(upright.side).toBeCloseTo(0, 6);
    // Face to the floor: gravity runs along the nose, so the same push up now shows on another axis.
    const down = new HeadReader().read(packet(1, [0, 1, 0], [0.04, 0.3, 0.03]), 0)!;
    expect(down.up).toBeCloseTo(0.3, 6);
    expect(down.side).toBeCloseTo(0.05, 6);
    const half = new HeadReader().read(packet(1, [0, Math.SQRT1_2, -Math.SQRT1_2], [0, 0.2, -0.2]), 0)!;
    expect(half.up).toBeCloseTo(0.2 * Math.SQRT2, 6);
    expect(half.side).toBeCloseTo(0, 6);
  });

  it('feels 1 g standing still and nothing in free fall, whichever way it points', () => {
    for (const g of [[0, 0, -1], [0.6, 0, -0.8], [0, 1, 0]] as V[]) {
      expect(new HeadReader().read(packet(1, g, [0, 0, 0]), 0)!.total).toBeCloseTo(1, 6);
      const falling = new HeadReader().read(packet(1, g, [-g[0], -g[1], -g[2]]), 0)!;
      expect(falling.total).toBeCloseTo(0, 6);
      expect(falling.up).toBeCloseTo(-1, 6);
    }
  });

  it('gives a tilt that does not jump when the face points at the floor', () => {
    const at = (deg: number) => new HeadReader().read(packet(1, [0, Math.sin(deg / 57.29578), -Math.cos(deg / 57.29578)], [0, 0, 0]), 0)!;
    expect(at(0).pitch).toBeCloseTo(0, 4);
    expect(at(80).pitch).toBeCloseTo(-80, 3);
    expect(at(100).pitch).toBeCloseTo(-100, 3);
    expect(tiltBetween(at(85), at(95))).toBeCloseTo(10, 3);
    expect(tiltBetween(at(0), at(75))).toBeCloseTo(75, 3);
  });

  it('evens out bursts of late packets, on the clock it is given', () => {
    const r = new HeadReader(), start = 1_798_400_000_000;
    for (let i = 0; i < 100; i++) r.read(packet(900 + i * 0.02, [0, 0, -1], [0, 0, 0]), start + i * 20 + (i % 5) * 12);
    const gaps = r.samples.slice(1).map((s, i) => s.t - r.samples[i].t);
    expect(Math.max(...gaps)).toBeLessThan(21);
    expect(Math.min(...gaps)).toBeGreaterThan(19);
    expect(Math.abs(r.samples[99].t - (start + 99 * 20))).toBeLessThan(5);
    expect(r.rate(start + 1980)).toBeGreaterThan(45);
  });

  it('says whether AirPods are sending', () => {
    const r = new HeadReader();
    expect(r.status(0)).toBe('off');
    r.read('{"type":"status","airpodsConnected":false}', 100);
    expect(r.status(100)).toBe('no-airpods');
    r.read(packet(1, [0, 0, -1], [0, 0, 0]), 200);
    expect(r.status(900)).toBe('streaming');
    expect(r.status(1300)).toBe('no-airpods');
  });

  it('starts again when the AirPods clock jumps back, and ignores broken text', () => {
    const r = new HeadReader();
    r.read(packet(9000, [0, 0, -1], [0, 0, 0]), 1000);
    expect(r.read(packet(3, [0, 0, -1], [0, 0, 0]), 4000)?.t).toBe(4000);
    for (const bad of ['', 'null', '7', '{"type":"motion"}', '{"type":"motion","timestamp":4,"gravity":{"x":0,"y":0,"z":0},"userAcceleration":{"x":0,"y":0,"z":0}}']) expect(r.read(bad, 4100)).toBeNull();
    expect(r.samples.every((s) => Number.isFinite(s.up))).toBe(true);
  });

  it('works with no rotation rate and no attitude', () => {
    const s = new HeadReader().read('{"type":"motion","timestamp":5,"gravity":{"x":0,"y":0,"z":-1},"userAcceleration":{"x":0,"y":0,"z":-0.1}}', 0)!;
    expect(s.turn).toBe(0);
    expect(s.up).toBeCloseTo(0.1, 6);
  });
});
