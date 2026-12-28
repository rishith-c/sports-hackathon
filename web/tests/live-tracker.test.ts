import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Body, Seen } from '../src/app/track';
import { liveTracker } from '../src/form/live-tracker';
import type { ToWorker } from '../src/pose-worker';

const open = vi.hoisted(() => vi.fn<() => Promise<Body>>());
vi.mock('../src/app/track', async original => ({ ...await original<typeof import('../src/app/track')>(), openBody: open }));
vi.mock('@mediapipe/tasks-vision', () => ({}));

const video = { videoWidth: 640, videoHeight: 480, readyState: 4 } as HTMLVideoElement;
const points = (visibility = 1) => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.1 + i / 50, z: 0, visibility }));
const detection = () => ({ world: points(), image: points() });
const blank: Seen = { frame: null, hidden: [], framing: {} };
const local = { read: vi.fn(() => blank), reset: vi.fn(), close: vi.fn() };
const freed = vi.fn();
const doc = Object.assign(new EventTarget(), { hidden: false, baseURI: 'https://somatic-topaz.vercel.app/app.html' });
let startup: 'ready' | 'error' | 'stall', worker: TestWorker;
class TestWorker {
  sent: ToWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminate = vi.fn();
  constructor() { worker = this; }
  postMessage(data: ToWorker) {
    this.sent.push(data);
    if ('base' in data) {
      if (startup === 'ready') this.reply('ready');
      if (startup === 'error') this.onerror?.();
    }
  }
  reply(data: unknown) { this.onmessage?.({ data }); }
}
beforeEach(() => {
  vi.clearAllMocks();
  startup = 'ready';
  doc.hidden = false;
  open.mockResolvedValue(local);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { userAgent: 'AppleWebKit/605 Safari/605' });
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('VideoFrame', class { close = freed; });
  vi.stubGlobal('OffscreenCanvas', class {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('drops busy frames, keeps camera timestamps and does not detect on the page in parallel', async () => {
  const t = await liveTracker(), tell = vi.fn();
  expect(worker.sent[0]).toMatchObject({ delegate: 'CPU', base: 'https://somatic-topaz.vercel.app/' });
  t.read(video, 100, tell);
  t.read(video, 120, tell);
  t.read(video, 140, tell);
  expect(worker.sent).toHaveLength(2);
  worker.reply(detection());
  expect(tell).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ frame: expect.objectContaining({ t: 100 }) }));
  expect(worker.sent).toHaveLength(2);
  t.read(video, 100, tell);
  t.read(video, 160, tell);
  expect(worker.sent[2]).toMatchObject({ t: 160 });
  expect(open).not.toHaveBeenCalled();
  t.close();
});

it('uses the same body, framing, and confidence checks as the clip tracker', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Chrome/135' });
  const t = await liveTracker(), tell = vi.fn();
  expect(worker.sent[0]).toMatchObject({ delegate: 'GPU' });
  const send = (at: number, data: unknown) => {
    t.read(video, at, tell);
    worker.reply(data);
    return tell.mock.lastCall![0] as Seen;
  };
  expect(send(100, detection()).frame?.joints).toHaveLength(99);
  expect(send(200, { world: points(0.2), image: points() }).frame).toBeUndefined();
  expect(send(800, { world: points(0.2), image: points() }).frame).toBeNull();
  const edge = detection();
  edge.image[11].x = 0.01;
  expect(send(1400, edge)).toMatchObject({ frame: null, framing: { tooClose: true } });
  expect(send(1500, {})).toMatchObject({ frame: null, framing: { confidence: 0 } });
  t.close();
});

it('ignores old-camera and closed replies without overlapping transfers', async () => {
  const t = await liveTracker(), tell = vi.fn();
  t.read(video, 1, tell);
  t.reset();
  t.read(video, 2, tell);
  expect(worker.sent).toHaveLength(2);
  worker.reply(detection());
  t.read(video, 3, tell);
  const late = worker.onmessage!;
  t.close(); t.close();
  late({ data: detection() });
  expect(tell).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it('drops hidden pictures and invalidates earlier work when the tab is restored', async () => {
  vi.useFakeTimers();
  const t = await liveTracker(), tell = vi.fn();
  t.read(video, 1, tell);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(open).not.toHaveBeenCalled();
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  worker.reply(detection());
  doc.hidden = true;
  t.read(video, 2, tell);
  expect(worker.sent).toHaveLength(2);
  expect(tell).not.toHaveBeenCalled();
  t.close();
});

it.each(['unsupported', 'error'])('uses the local reader after %s startup', async how => {
  if (how === 'unsupported') vi.stubGlobal('VideoFrame', undefined); else startup = 'error';
  const t = await liveTracker(), tell = vi.fn();
  if (how === 'error') expect(worker.terminate).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  t.read(video, 20, tell);
  expect(local.read).toHaveBeenCalledWith(video, 20);
  expect(tell).toHaveBeenCalledWith(blank);
  t.reset(); t.close(); t.close();
  expect(local.reset).toHaveBeenCalledOnce();
  expect(local.close).toHaveBeenCalledOnce();
});

it('terminates a silent worker during setup before opening the local detector', async () => {
  vi.useFakeTimers();
  startup = 'stall';
  const previous = worker, loading = liveTracker();
  await vi.waitFor(() => expect(worker).not.toBe(previous));
  await vi.advanceTimersByTimeAsync(12_001);
  const t = await loading;
  expect(open).toHaveBeenCalledOnce();
  expect(worker.terminate).toHaveBeenCalledOnce();
  t.close();
});

it('recovers from a stalled worker, discards the late reply and reads the next fresh frame', async () => {
  vi.useFakeTimers();
  const t = await liveTracker(), tell = vi.fn();
  t.read(video, 10, tell);
  const late = worker.onmessage!;
  await vi.advanceTimersByTimeAsync(6000);
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  late({ data: detection() });
  expect(tell).not.toHaveBeenCalled();
  t.read(video, 6020, tell);
  expect(local.read).toHaveBeenCalledWith(video, 6020);
  t.close();
});

it('closes an untransferable frame and releases a late fallback after closing', async () => {
  let resolve!: (body: Body) => void;
  open.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const t = await liveTracker();
  worker.postMessage = () => { throw Error('Transfer not supported'); };
  t.read(video, 20, vi.fn());
  expect(freed).toHaveBeenCalledOnce();
  t.close();
  resolve(local);
  await Promise.resolve();
  expect(local.close).toHaveBeenCalledOnce();
});

it('allows cropped legs only for push-ups and still rejects a head without visible arms', async () => {
  const t = await liveTracker(), tell = vi.fn();
  const cropped = { world: points(.1), image: points(.1) };
  for (const i of [11, 12, 13, 14, 15, 16]) cropped.world[i].visibility = cropped.image[i].visibility = .95;
  for (const i of [27, 28]) cropped.image[i].y = 1.35;
  t.read(video, 100, tell, true);
  worker.reply(cropped);
  expect(tell.mock.lastCall![0]).toMatchObject({
    frame: { t: 100, picture: expect.any(Array) }, hidden: [27, 28], framing: { tooClose: false },
  });
  t.read(video, 800, tell);
  worker.reply(cropped);
  expect(tell.mock.lastCall![0]).toMatchObject({ frame: null, framing: { tooClose: true } });
  for (let i = 0; i < 17; i++) cropped.world[i].visibility = cropped.image[i].visibility = i <= 12 ? .95 : .1;
  t.read(video, 1500, tell, true);
  worker.reply(cropped);
  expect(tell.mock.lastCall![0].frame).toBeNull();
  t.close();
});

it('passes the selected push-up mode to the local detector', async () => {
  vi.stubGlobal('VideoFrame', undefined);
  const t = await liveTracker();
  t.read(video, 42, vi.fn(), true);
  expect(local.read).toHaveBeenCalledWith(video, 42, 'pushup');
  t.close();
});

it('keeps a basketball pose with cropped feet in both the worker and fallback', async () => {
  const t = await liveTracker(), tell = vi.fn(), cropped = detection();
  for (const i of [27, 28]) cropped.image[i].y = 1.01;
  t.read(video, 100, tell, 'partial');
  worker.reply(cropped);
  expect(tell.mock.lastCall![0]).toMatchObject({
    frame: { t: 100, pictureAspect: 640 / 480 }, hidden: [27, 28], framing: { tooClose: true },
  });
  t.read(video, 800, tell);
  worker.reply(cropped);
  expect(tell.mock.lastCall![0].frame).toBeNull();
  t.close();
  vi.stubGlobal('VideoFrame', undefined);
  const fallback = await liveTracker();
  fallback.read(video, 1200, tell, 'partial');
  expect(local.read).toHaveBeenCalledWith(video, 1200, false);
  fallback.close();
});
