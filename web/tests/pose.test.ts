import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPoseWatcher, FloorTracker } from '../src/pose';
import { practiceFrame, PUSHUP, pushupFrame, repLength } from '../src/practice';
import { J, type PoseFrame } from '../src/types';

const { loaded, reader, release } = vi.hoisted(() => {
  const release = vi.fn();
  const reader = { close: vi.fn(), detectForVideo: vi.fn(() => ({ worldLandmarks: [], landmarks: [], close: release })) };
  return { loaded: vi.fn(async () => reader), reader, release };
});
vi.mock('@mediapipe/tasks-vision', () => ({ FilesetResolver: { forVisionTasks: async () => ({}) }, PoseLandmarker: { createFromOptions: loaded } }));

const ASPECT = 16 / 9, LEGS: number[] = [J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle];
/** A player standing in a 16:9 picture, as the model reports them. */
function standing(legs = 0.95, size = 0.3, down = 0) {
  const f = practiceFrame(500), at = (i: number) => f.joints.slice(i * 3, i * 3 + 3), hip = (at(J.leftHip)[1] + at(J.rightHip)[1]) / 2;
  const world = Array.from({ length: 33 }, (_, i) => ({ x: at(i)[0], y: hip - at(i)[1], z: -at(i)[2], visibility: 1 }));
  return { world, image: world.map((p, i) => ({ x: 0.5 + (p.x * size) / ASPECT, y: 0.5 + p.y * size + down, z: 0, visibility: LEGS.includes(i) ? legs : 0.99 })) };
}

it('hands on the points in the picture, in picture heights', () => {
  const { world, image } = standing(), f = new FloorTracker().place(0, world, image, ASPECT);
  expect(f.picture).toHaveLength(99);
  expect(f.picture!.slice(J.leftKnee * 3, J.leftKnee * 3 + 3)).toEqual([image[J.leftKnee].x * ASPECT, image[J.leftKnee].y, 0.95]);
});

it('learns neither its size nor its floor from a body it only guessed', () => {
  const fresh = new FloorTracker(), fooled = new FloorTracker(), real = standing(), tree = standing(0.3, 0.1, 0.2);
  for (let t = 0; t < 2000; t += 33) fooled.place(t, tree.world, tree.image, ASPECT);
  expect(fooled.place(2000, real.world, real.image, ASPECT).joints).toEqual(fresh.place(2000, real.world, real.image, ASPECT).joints);
});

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

describe('a tracking thread that is slow', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });
  /** The thread answers each picture after `slow` ms. */
  async function thread(slow: () => number) {
    vi.useFakeTimers();
    const heard: number[] = [];
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { baseURI: 'http://127.0.0.1/' });
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('VideoFrame', class { close() {} });
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      terminate() {}
      postMessage(m: object) { setTimeout(() => this.onmessage?.({ data: 'base' in m ? 'ready' : {} }), 'base' in m ? 20_000 : slow()); }
    });
    const started = createPoseWatcher('full', () => heard.push(performance.now()));
    await vi.advanceTimersByTimeAsync(20_000);
    const read = await started, video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;
    return { heard, close: read.close, async run(ms: number) { for (let t = 0; t < ms; t += 100) { read(video, performance.now()); await vi.advanceTimersByTimeAsync(100); } } };
  }
  it('gets time to load over a slow network and to answer on a busy computer, and nothing is loaded twice', async () => {
    let slow = 30;
    const t = await thread(() => slow);
    await t.run(1000);
    slow = 2500;
    await t.run(6000);
    expect(loaded).not.toHaveBeenCalled();
    // The worker answers during setup, then stalls again. Reuse the spare.
    loaded.mockImplementationOnce(async () => { await new Promise((r) => setTimeout(r, 1500)); return reader; });
    slow = 5000;
    await t.run(16_000);
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(reader.detectForVideo).toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(reader.detectForVideo.mock.calls.length);
    t.close();
    t.close();
    expect(reader.close).toHaveBeenCalledTimes(1);
  });
  it('releases a spare that finishes loading after the camera closes', async () => {
    let slow = 30;
    const t = await thread(() => slow);
    await t.run(1000);
    loaded.mockImplementationOnce(async () => { await new Promise((r) => setTimeout(r, 2500)); return reader; });
    slow = 5000;
    await t.run(4500);
    expect(loaded).toHaveBeenCalledTimes(1);
    t.close();
    await vi.advanceTimersByTimeAsync(3000);
    expect(reader.detectForVideo).not.toHaveBeenCalled();
    expect(reader.close).toHaveBeenCalledTimes(1);
  });
});
