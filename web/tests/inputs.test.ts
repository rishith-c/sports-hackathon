import { describe, expect, it, vi } from 'vitest';
import { HandReader } from '../src/hand';
import { FloorTracker } from '../src/pose';
import { practiceFrame } from '../src/practice';
import { J } from '../src/types';

vi.mock('@mediapipe/tasks-vision', () => ({}));
vi.stubGlobal('WebSocket', class {});

/** Turns a practice frame into what the model reports: hip-centred joints, plus where they land in a 16:9 picture. */
function seen(t: number) {
  const f = practiceFrame(t);
  const at = (i: number) => ({ x: f.joints[i * 3], y: f.joints[i * 3 + 1], z: f.joints[i * 3 + 2] });
  const hipY = (at(J.leftHip).y + at(J.rightHip).y) / 2;
  const all = Array.from({ length: 33 }, (_, i) => at(i));
  const distance = 3.5, zoom = 1.1;
  return {
    truth: f,
    world: all.map((p) => ({ x: p.x, y: hipY - p.y, z: -p.z, visibility: 1, presence: 1 })),
    image: all.map((p) => ({ x: 0.5 + (p.x * zoom) / (distance - p.z) / (16 / 9), y: 0.5 - ((p.y - 1.1) * zoom) / (distance - p.z), z: 0, visibility: 1, presence: 1 })),
  };
}

describe('FloorTracker', () => {
  it('sees the jump and keeps the feet on the floor the rest of the time', () => {
    const floor = new FloorTracker();
    let highest = 0;
    for (let t = 0; t < 4200; t += 33) {
      const s = seen(t);
      const f = floor.place(t, s.world, s.image, 16 / 9);
      highest = Math.max(highest, f.footHeight);
      if (t > 300 && t < 1700) expect(f.footHeight).toBe(0);
    }
    expect(highest).toBeGreaterThan(0.24);
    expect(highest).toBeLessThan(0.4);
  });
});

describe('HandReader', () => {
  const packet = (s: number, x: number) => JSON.stringify({ type: 'motion', timestamp: s, rotationRate: { x, y: 0, z: 0 } });

  it('converts to degrees per second and evens out bursts of late packets', () => {
    const r = new HandReader('ws://test');
    for (let i = 0; i < 100; i++) r.read(packet(900 + i * 0.02, Math.PI), 10_000 + i * 20 + (i % 5) * 12);
    expect(r.samples[50].speed).toBeCloseTo(180, 6);
    const gaps = r.samples.slice(1).map((s, i) => s.t - r.samples[i].t);
    expect(Math.max(...gaps)).toBeLessThan(21);
    expect(Math.min(...gaps)).toBeGreaterThan(19);
  });

  it('ignores status messages and broken text', () => {
    const r = new HandReader('ws://test');
    r.read('{"type":"status","airpodsConnected":false}');
    r.read('not json');
    expect(r.samples).toHaveLength(0);
  });
});
