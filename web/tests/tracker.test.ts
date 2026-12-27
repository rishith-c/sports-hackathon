import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveBody } from '../src/live';
import { fromPicture } from '../src/pose';
import { openTracker } from '../src/tracker';
import { J, type PoseFrame } from '../src/types';

vi.mock('@mediapipe/tasks-vision', () => ({}));

/** A hand that swings 40 cm to each side, once a second, seen 30 times a second. Everything else stands still. */
const hand = (t: number) => 0.4 * Math.sin((t / 1000) * 2 * Math.PI);
const body = (t: number, shake = 0): PoseFrame => {
  const joints = Array.from({ length: 99 }, (_, i) => Math.floor(i / 3) / 33 + shake * Math.sin(i * 12.9 + t * 78.2));
  joints[J.rightWrist * 3] = hand(t);
  return { t, joints, footHeight: 0 };
};
/** What a 60 Hz screen draws when every picture arrives 40 ms after it was filmed. */
function drawn(show: LiveBody, shake = 0) {
  const out: { t: number; joints: number[] }[] = [];
  let next = 0;
  for (let now = 40; now < 3000; now += 1000 / 60) {
    while (next + 40 <= now) { show.see(body(next, shake), next + 40); next += 1000 / 30; }
    out.push({ t: now, joints: show.at(now)!.joints });
  }
  return out.filter((o) => o.t > 500);
}
const worst = (l: number[]) => Math.max(...l.map(Math.abs));

describe('LiveBody', () => {
  it('shows a moving hand where it is now, not where it was filmed', () => {
    const seen = drawn(new LiveBody()), mean = (l: number[]) => l.reduce((a, x) => a + Math.abs(x), 0) / l.length;
    // Without it a drawing shows a picture that is 40 to 73 ms old.
    const late = mean(seen.map((s) => hand(s.t - 57) - hand(s.t))), off = mean(seen.map((s) => s.joints[J.rightWrist * 3] - hand(s.t)));
    expect(late).toBeGreaterThan(0.08);
    // Calm joints at rest cost some of the speed: a filter this quick would show every shake of the tracker.
    expect(off).toBeLessThan(late * 0.85);
  });

  it('keeps a still body calmer than the tracker sees it', () => {
    const seen = drawn(new LiveBody(), 0.01), knee = seen.map((s) => s.joints[J.leftKnee * 3]), rest = J.leftKnee / 33;
    expect(worst(knee.map((x) => x - rest))).toBeLessThan(0.008);
  });

  it('moves in smaller steps than the pictures of the camera', () => {
    const x = drawn(new LiveBody()).map((s) => s.joints[J.rightWrist * 3]), steps = x.slice(1).map((v, i) => v - x[i]);
    // From one picture to the next the hand moves up to 8.4 cm, and that would show as one step.
    expect(worst(steps)).toBeLessThan(0.07);
  });

  it('starts again after the player was away, and does not run on without pictures', () => {
    const show = new LiveBody();
    for (let t = 0; t < 1000; t += 33) show.see(body(t));
    const a = show.at(2000)!.joints, b = show.at(5000)!.joints;
    expect(worst(b.map((v, i) => v - a[i]))).toBeLessThan(0.001);
    show.see(body(5250));
    expect(show.at(5250)!.joints[J.rightWrist * 3]).toBeCloseTo(hand(5250), 5);
    show.forget();
    expect(show.at(5300)).toBeNull();
  });

  it('takes frames from another clock, such as a phone', () => {
    const show = new LiveBody();
    for (let t = 0; t < 500; t += 33) show.see({ ...body(t), t: t + 9e6 }, t);
    expect(Math.abs(show.at(500)!.joints[J.rightWrist * 3])).toBeLessThan(0.45);
  });
});

describe('fromPicture', () => {
  const real = Array.from({ length: 33 }, (_, i) => ({ x: Math.sin(i * 1.7) * 0.4, y: Math.cos(i * 2.3) * 0.8, z: Math.sin(i * 0.9) * 0.25 }));
  for (const k of [0, 1, 2] as const) { const a = 'xyz'[k] as 'x'; const mid = (real[J.leftHip][a] + real[J.rightHip][a]) / 2; for (const p of real) p[a] -= mid; }
  const picture = (lens: number) => real.map((p) => ({ x: 0.5 + (lens * (p.x + 0.3)) / (p.z + 3.4) / (16 / 9), y: 0.5 + (lens * (p.y - 0.1)) / (p.z + 3.4), z: 0, visibility: 1 }));
  const mean = (l: { x: number; y: number }[]) => l.reduce((s, p, i) => s + Math.hypot(p.x - real[i].x, p.y - real[i].y), 0) / l.length;
  const rough = real.map((p, i) => ({ x: p.x + 0.06 * Math.sin(i * 7.1), y: p.y + 0.06 * Math.sin(i * 5.3), z: p.z, visibility: 1 }));

  it('moves joints to where the picture shows them, whatever the lens', () => {
    for (const lens of [1, 1.3, 1.7]) expect(mean(fromPicture(rough, picture(lens), 16 / 9)), `lens ${lens}`).toBeLessThan(mean(rough) * 0.7);
  });

  it('leaves the body alone when the two answers do not fit together', () => {
    const nonsense = real.map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
    expect(fromPicture(rough, nonsense, 16 / 9)).toBe(rough);
  });
});

describe('openTracker', () => {
  /** A thread that answers only when the test says so. */
  class Thread {
    static last: Thread;
    static broken = false;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { message: string }) => void) | null = null;
    asked: number[] = [];
    ended = false;
    constructor() { Thread.last = this; }
    postMessage(m: { open?: unknown; t: number }) {
      if (m.open) queueMicrotask(() => this.onmessage?.({ data: Thread.broken ? { failed: 'No graphics here.' } : { ready: true } }));
      else this.asked.push(m.t);
    }
    answer() { this.onmessage?.({ data: { seen: { frame: body(this.asked[this.asked.length - 1]), framing: { confidence: 1 } } } }); }
    terminate() { this.ended = true; }
  }
  let made: { closed: boolean }[] = [];
  const video = {} as HTMLVideoElement, settle = () => new Promise((r) => setTimeout(r));
  beforeEach(() => {
    made = []; Thread.broken = false;
    vi.stubGlobal('Worker', Thread);
    vi.stubGlobal('document', { baseURI: 'http://localhost/' });
    vi.stubGlobal('createImageBitmap', async () => { const p = { closed: false, close() { p.closed = true; } }; made.push(p); return p; });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the newest picture next and throws the older ones away', async () => {
    const seen: number[] = [], tracker = await openTracker('full', (f) => { if (f) seen.push(f.t); });
    expect(tracker.beside).toBe(true);
    for (const t of [1, 2, 3, 4]) { tracker.look(video, t); await settle(); }
    expect(Thread.last.asked).toEqual([1]);
    Thread.last.answer();
    expect(Thread.last.asked).toEqual([1, 4]);
    expect(made.map((p) => p.closed)).toEqual([false, true, true, false]);
    Thread.last.answer();
    expect(seen).toEqual([1, 4]);
  });

  it('says nothing after it was closed', async () => {
    const seen: unknown[] = [], tracker = await openTracker('full', (f) => seen.push(f)), thread = Thread.last;
    tracker.look(video, 1); await settle();
    tracker.close(); thread.answer();
    tracker.look(video, 2); await settle();
    expect(seen).toEqual([]);
    expect(thread.ended).toBe(true);
    expect(made[1].closed).toBe(true);
  });

  it('falls back to the page itself when the thread cannot start', async () => {
    Thread.broken = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The stand-in for MediaPipe is empty, so the page's own reader fails too: this shows that it was asked.
    await expect(openTracker('full', () => {})).rejects.toThrow();
    expect(Thread.last.ended).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
