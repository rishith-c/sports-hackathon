import { describe, expect, it, vi } from 'vitest';
import { FloorTracker } from '../src/pose';
import { PUSHUP, pushupFrame, repLength } from '../src/practice';
import { J, type PoseFrame } from '../src/types';

vi.mock('@mediapipe/tasks-vision', () => ({}));

/** What the model would report for this body: joints around the hips, and where they land in a 16:9 picture. */
function seen(f: PoseFrame) {
  const all = Array.from({ length: 33 }, (_, i) => ({ x: f.joints[i * 3], y: f.joints[i * 3 + 1], z: f.joints[i * 3 + 2] }));
  const hip = (all[J.leftHip].y + all[J.rightHip].y) / 2, distance = 3, zoom = 1.1;
  return {
    world: all.map((p) => ({ x: p.x, y: hip - p.y, z: -p.z, visibility: 1, presence: 1 })),
    image: all.map((p) => ({ x: 0.5 + (p.x * zoom) / (distance - p.z) / (16 / 9), y: 0.5 - ((p.y - 0.5) * zoom) / (distance - p.z), z: 0, visibility: 1, presence: 1 })),
  };
}

describe('FloorTracker on the floor', () => {
  it('keeps the hands down during push-ups, also on the knees with the feet up', () => {
    const floor = new FloorTracker();
    for (let t = 0; t < 4 * repLength(PUSHUP); t += 33) {
      const f = pushupFrame(t);
      const kneeling = t > 2 * repLength(PUSHUP);
      if (kneeling) for (const [knee, ankle, heel, foot] of [[J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot], [J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot]]) {
        for (const i of [ankle, heel, foot]) { f.joints[i * 3] = f.joints[knee * 3] - 0.05; f.joints[i * 3 + 1] += 0.45; }
      }
      const { world, image } = seen(f);
      const placed = floor.place(t, world, image, 16 / 9);
      expect(placed.footHeight).toBe(0);
      expect(Math.abs(placed.joints[J.rightWrist * 3 + 1] - 0.05)).toBeLessThan(0.02);
    }
  });
});

describe('FloorTracker and a player who walks', () => {
  /** Stands at one distance, steps nearer, steps back, then jumps 30 cm. */
  it('finds the floor again after a step towards the camera and back', () => {
    const floor = new FloorTracker(), air = Math.sqrt((8 * 0.3) / 9.81) * 1000, out: { t: number; h: number }[] = [];
    for (let t = 1; t < 4000; t += 33) {
      const f = pushupFrame(0), near = t > 1000 && t < 1700 ? 0.6 : 0, u = t - 2600, up = u > 0 && u < air ? (4.905 * u * (air - u)) / 1e6 : 0;
      for (let i = 0; i < 33; i++) { f.joints[i * 3 + 1] += up; f.joints[i * 3 + 2] += near; }
      const { world, image } = seen(f);
      out.push({ t, h: floor.place(t, world, image, 16 / 9).footHeight });
    }
    const between = (a: number, b: number) => out.filter((o) => o.t > a && o.t < b).map((o) => o.h);
    expect(Math.max(...between(2100, 2590)), 'standing after the step back').toBeLessThan(0.02);
    expect(Math.max(...between(2600, 2600 + air))).toBeGreaterThan(0.26);
    expect(Math.max(...between(2600 + air + 60, 4000)), 'after landing').toBe(0);
  });
});
