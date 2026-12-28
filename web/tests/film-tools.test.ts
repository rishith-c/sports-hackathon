import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Seen } from '../src/app/track';
import type { CameraState } from '../src/camera';
import type { PoseFrame } from '../src/types';

/* The camera, the tracker and the video element are stand-ins. This checks what film.ts does with them, not a real camera. */

const body = (t: number): PoseFrame => ({ t, joints: new Array(99).fill(0.5), footHeight: 0 });
const state = (s: Partial<CameraState>): CameraState => ({ phase: 'live', cameras: [{ id: 'a', label: 'iPhone' }, { id: 'b', label: 'FaceTime HD' }], current: { id: 'a', label: 'iPhone' }, width: 1920, height: 1080, arriving: 30, read: 30, delay: 40, text: '', ...s });

/** One camera, driven by the test. */
const dev = vi.hoisted(() => ({ all: [] as { frame: (t: number) => void; change: (s: unknown) => void; settled: () => void; failed: (e: Error) => void; stopped: number; chosen: string[]; stream: unknown; hold: boolean }[] }));
vi.mock('../src/camera', () => ({
  Camera: class {
    hold = false; stream: unknown = null; stopped = 0; chosen: string[] = []; settled = () => {}; failed: (e: Error) => void = () => {};
    constructor(_v: unknown, public frame: (t: number) => void, public change: (s: unknown) => void) { dev.all.push(this); }
    start(initial?: MediaStream) { this.stream = initial; return new Promise<void>((done, fail) => { this.settled = done; this.failed = fail; }); }
    choose(id: string) { this.chosen.push(id); return this.start(); }
    stop() { this.stopped++; }
  },
}));
const track = vi.hoisted(() => ({ loading: null as Promise<void> | null, next: null as null | ((t: number, whole?: boolean) => unknown), closed: 0, resets: 0, reads: [] as [number, boolean | undefined][] }));
vi.mock('../src/app/track', () => ({
  delegateFor: () => 'GPU',
  openBody: async () => {
    await track.loading;
    return {
      read: (_v: unknown, t: number, whole?: boolean) => { track.reads.push([t, whole]); return track.next!(t, whole); },
      reset: () => { track.resets++; }, close: () => { track.closed++; },
    };
  },
}));

class Video extends EventTarget {
  style = { cssText: '' }; muted = false; playsInline = false; autoplay = false; preload = ''; videoWidth = 1920; videoHeight = 1080; readyState = 4; gone = false;
  duration = film.long; private at = 0;
  set src(_: string) { setTimeout(() => this.dispatchEvent(new Event(film.broken ? 'error' : 'loadeddata')), 0); }
  get currentTime() { return this.at; }
  set currentTime(t: number) { this.at = Math.min(t, film.real); if (t > 1e6) this.duration = film.real; setTimeout(() => this.dispatchEvent(new Event('seeked')), 0); }
  removeAttribute() {} load() {} remove() { this.gone = true; }
}
const film = { long: 1, real: 1, broken: false };
/** What the browser answers when the page asks for the camera, or '' for yes. */
let refused = '';
let videos: Video[] = [], links: string[] = [], revoked: string[] = [];
const { film: tools } = await import('../src/form/film');
const seen = (s: Partial<Seen>): Seen => ({ framing: { confidence: 0.9 }, hidden: [], ...s });
const settle = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => {
  refused = '';
  Object.assign(film, { long: 1, real: 1, broken: false }); videos = []; links = []; revoked = []; dev.all.length = 0;
  Object.assign(track, { loading: null, next: (t: number) => seen({ frame: body(t) }), closed: 0, resets: 0, reads: [] });
  vi.stubGlobal('document', { createElement: () => { const v = new Video(); videos.push(v); return v; }, body: { append() {} } });
  vi.stubGlobal('navigator', { userAgent: 'Chrome/1', mediaDevices: { getUserMedia: async () => { if (refused) throw new DOMException('', refused); return { getTracks: () => [{ stop() {} }] }; } } });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { links.push(`blob:${links.length}`); return links.at(-1)!; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => { revoked.push(u); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the camera', () => {
  async function start(skill?: string) {
    const opening = tools.open(skill); await settle(); const device = dev.all[0];
    device.change(state({ phase: 'starting', current: null })); device.change(state({}));
    const camera = await opening; await settle();
    return { camera, device };
  }
  it('keeps cropped joints on a prewarmed push-up take and asks for arms instead of feet', async () => {
    tools.warm?.();
    const { camera, device } = await start('pushup'), hints: (string | null)[] = [];
    camera.onChange!(s => hints.push(s.hint));
    track.next = t => seen({ frame: body(t), hidden: [27, 28] });
    camera.record();
    const t = performance.now() + 40;
    device.frame(t);
    expect(track.reads.at(-1)).toEqual([t, 'pushup']);
    track.next = () => seen({ frame: null, framing: { tooClose: true } });
    device.frame(t + 40);
    expect(hints.at(-1)).toContain('shoulders');
    expect((await camera.stop()).frames[0]).toMatchObject({ hidden: [27, 28] });
    camera.close();
  });
  it('opens only once and hands the permission stream to the camera while it is live', async () => {
    const stop = vi.fn(), stream = { getTracks: () => [{ stop }] };
    const ask = vi.fn(async () => stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: ask } });
    const { camera, device } = await start();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(device.stream).toBe(stream);
    expect(stop).not.toHaveBeenCalled();
    camera.close();
  });
  it('times out an unanswered prompt and stops a stream that arrives after that', async () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    let allow!: () => void;
    const request = new Promise(resolve => { allow = () => resolve({ getTracks: () => [{ stop }] }); });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => request } });
    const failed = expect(tools.open()).rejects.toThrow('permission is still pending');
    await vi.advanceTimersByTimeAsync(30_000);
    await failed;
    expect(dev.all).toHaveLength(0);
    allow();
    await vi.advanceTimersByTimeAsync(1);
    expect(stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('holds the input through a take and never scores a replacement camera against the old film', async () => {
    const { camera, device } = await start(), told: (PoseFrame | null)[] = [], hints: (string | null)[] = [];
    camera.onFrame(f => told.push(f));
    camera.onChange!(s => hints.push(s.hint));
    camera.record();
    const t = performance.now();
    device.frame(t + 40);
    camera.record(); // A second press cannot drop the first pictures.
    expect(device.hold).toBe(true);
    await camera.use!('b');
    expect(device.chosen).toEqual([]);
    device.stream = {};
    device.change(state({ current: { id: 'b', label: 'FaceTime HD' } }));
    device.frame(t + 90);
    const got = await camera.stop();
    expect(got.frames).toHaveLength(1);
    expect(told.at(-1)).toBeNull();
    expect(hints.at(-1)).toContain('camera changed');
    expect(device.hold).toBe(false);
    camera.record();
    expect(device.hold).toBe(true);
    camera.close();
    expect(device.hold).toBe(false);
  });
  it('opens with the first picture, and is busy until the best picture was found', async () => {
    const { camera, device } = await start();
    expect(camera.busy!()).toBe(true);
    device.settled(); await settle();
    expect(camera.busy!()).toBe(false);
    void camera.use!('b'); expect(device.chosen).toEqual(['b']); expect(camera.busy!()).toBe(true);
  });
  it('waits for the first picture even when cached camera settings let start finish early', async () => {
    vi.useFakeTimers();
    const opening = tools.open();
    await vi.advanceTimersByTimeAsync(1);
    const device = dev.all[0];
    device.settled();
    await vi.advanceTimersByTimeAsync(200);
    expect(device.stopped).toBe(0);
    device.change(state({}));
    const camera = await opening;
    expect(camera.busy!()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    camera.close();
  });
  it('reports a tracker failure even after live video has arrived', async () => {
    vi.useFakeTimers();
    let reject!: (e: Error) => void;
    track.loading = new Promise((_, fail) => { reject = fail; });
    const opening = tools.open();
    await vi.advanceTimersByTimeAsync(1);
    const device = dev.all[0];
    device.change(state({})); device.settled();
    await vi.advanceTimersByTimeAsync(250);
    reject(new Error('model download failed'));
    await expect(opening).rejects.toThrow('Body tracking');
    expect(device.stopped).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('closes a late tracker after camera startup failed', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    track.loading = new Promise((done) => { finish = done; });
    const opening = tools.open();
    await vi.advanceTimersByTimeAsync(1);
    const device = dev.all[0];
    device.failed(new Error('camera unavailable'));
    await expect(opening).rejects.toThrow('camera unavailable');
    finish();
    await vi.advanceTimersByTimeAsync(1);
    expect(track.closed).toBe(1);
    expect(device.stopped).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('says no when the camera is blocked, missing or lost before startup, and switches everything off', async () => {
    for (const phase of ['blocked', 'none', 'lost'] as const) {
      const opening = tools.open(); opening.catch(() => {}); await settle(); dev.all.at(-1)!.change(state({ phase, current: null }));
      await expect(opening).rejects.toThrow(); expect(dev.all.at(-1)!.stopped).toBe(1);
    }
    expect(track.closed).toBe(3);
  });
  it('times out a camera that never delivers a picture and releases the tracker', async () => {
    vi.useFakeTimers();
    const quiet = tools.open();
    const failed = expect(quiet).rejects.toThrow('No picture');
    await vi.advanceTimersByTimeAsync(1);
    dev.all[0].settled();
    await vi.advanceTimersByTimeAsync(30_000);
    await failed;
    expect(track.closed).toBe(1);
    expect(dev.all[0].stopped).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('tells the player what to do when the browser refuses the camera, before anything else opens', async () => {
    refused = 'NotAllowedError'; await expect(tools.open()).rejects.toThrow('not allowed yet');
    refused = 'NotFoundError'; await expect(tools.open()).rejects.toThrow('No camera found');
    expect(dev.all).toHaveLength(0);
  });
  it('starts the film clock at 0 and keeps only bodies that were filmed after that', async () => {
    const { camera, device } = await start(), told: (PoseFrame | null)[] = [];
    camera.onFrame((f) => told.push(f));
    device.frame(performance.now() - 60);
    camera.record();
    const t = performance.now(); device.frame(t - 40); device.frame(t + 100); track.next = () => seen({ frame: null }); device.frame(t + 133); track.next = () => seen({}); device.frame(t + 150);
    const got = await camera.stop();
    expect(got.frames).toHaveLength(1); expect(got.frames[0].t).toBeGreaterThan(95); expect(got.frames[0].t).toBeLessThan(110);
    expect(Math.abs(got.start! - t)).toBeLessThan(5); expect(got.film).toBeNull();
    // A single uncertain picture is not told at all.
    expect(told.map((f) => f && 1)).toEqual([1, 1, 1, null]);
    expect(await camera.stop()).toEqual({ frames: [], film: null });
  });
  it('gives one hint at a time, and forgets the floor when the picture changes', async () => {
    const { camera, device } = await start(), hints: (string | null)[] = [];
    camera.onChange!((c) => hints.push(c.hint));
    track.next = () => seen({ frame: null, framing: { tooClose: true } }); device.frame(performance.now() + 1);
    track.next = (t: number) => seen({ frame: body(t) }); device.frame(performance.now() + 2);
    device.change(state({ phase: 'lost' }));
    expect(hints).toEqual([null, expect.stringContaining('Step back'), null, expect.stringContaining('camera is gone')]);
    expect(track.resets).toBe(1);
    device.change(state({ current: { id: 'b', label: 'FaceTime HD' } })); device.frame(performance.now() + 50);
    expect(track.resets).toBe(2);
  });
  it('can be closed twice', async () => {
    const { camera, device } = await start();
    camera.close(); camera.close();
    expect(device.stopped).toBe(1); expect(track.closed).toBe(1);
    device.frame(performance.now() + 500); expect(track.reads).toHaveLength(0);
  });
});

describe('a film from a file', () => {
  const file = new File(['x'], 'a.mov');
  it('uses the same upper-body checks on a push-up clip', async () => {
    await tools.read(file, () => {}, () => false, 'pushup');
    expect(track.reads[0][1]).toBe('pushup');
  });
  it('reads every step of the film in order, and hands over the link to it', async () => {
    const done: number[] = [], got = await tools.read(file, (d) => done.push(d), () => false);
    expect(got.frames).toHaveLength(30); expect(got.film).toBe('blob:0'); expect(revoked).toEqual([]);
    expect(got.frames.map((f) => f.t)).toEqual([...got.frames.map((f) => f.t)].sort((a, b) => a - b));
    expect(got.frames[0].t).toBeCloseTo(1000 / 60, 5); expect(done.at(-1)).toBe(1);
    expect(track.reads.every(([, whole]) => whole === false)).toBe(true);
    expect(track.closed).toBe(1); expect(videos[0].gone).toBe(true);
  });
  it('looks less often at long films and stops after a minute', async () => {
    Object.assign(film, { long: 30, real: 30 }); expect((await tools.read(file, () => {}, () => false)).frames).toHaveLength(600);
    Object.assign(film, { long: 200, real: 200 }); expect((await tools.read(file, () => {}, () => false)).frames).toHaveLength(900);
  }, 20_000);
  it('finds out how long a film from a browser is', async () => {
    Object.assign(film, { long: Infinity, real: 2 });
    expect((await tools.read(file, () => {}, () => false)).frames).toHaveLength(60);
  });
  it('marks joints outside of the picture and leaves out pictures without a body', async () => {
    track.next = (t: number) => (t < 500 ? seen({ frame: null }) : seen({ frame: body(t), hidden: [27, 28] }));
    const { frames } = await tools.read(file, () => {}, () => false);
    expect(frames).toHaveLength(15); expect(frames[0]).toMatchObject({ hidden: [27, 28] });
  });
  it('stops when the player goes back, and never keeps the film', async () => {
    let n = 0;
    const got = await tools.read(file, () => { n++; }, () => n > 4);
    expect(got.film).toBeNull(); expect(got.frames).toHaveLength(5); expect(revoked).toEqual(['blob:0']); expect(track.closed).toBe(1);
  });
  it('says so when a film cannot be played', async () => {
    film.broken = true;
    await expect(tools.read(file, () => {}, () => false)).rejects.toThrow(); expect(revoked).toEqual(['blob:0']);
  });
});

describe('framing during a live take', () => {
  it.each(['shot', 'pound', 'crossover', 'betweenlegs', 'behindback', 'inandout', 'throw', 'broadjump', 'highjump'])('%s respects the joints it needs', async skill => {
    const opening = tools.open(skill); await settle(); const device = dev.all[0];
    device.change(state({}));
    const camera = await opening, hints: (string | null)[] = [];
    camera.onChange!(s => hints.push(s.hint));
    camera.record();
    const at = performance.now() + 40;
    track.next = t => seen({ frame: body(t), framing: { tooClose: true } });
    device.frame(at);
    expect(track.reads.at(-1)).toEqual([at, false]);
    expect(hints.at(-1)).toBeNull();
    track.next = t => seen({ frame: body(t), framing: { tooClose: true }, hidden: [27, 28] });
    device.frame(at + 40);
    if (skill.endsWith('jump')) expect(hints.at(-1)).toContain('feet');
    else {
      expect(hints.at(-1)).toBeNull();
      track.next = t => seen({ frame: body(t), hidden: [15, 16] });
      device.frame(at + 80);
      expect(hints.at(-1)).toContain('hands');
    }
    const { frames } = await camera.stop();
    expect(frames).toHaveLength(skill.endsWith('jump') ? 1 : 2);
    camera.close();
  });
});
