import { afterEach, expect, it, vi } from 'vitest';
import { PlayerLanes, watchPair, type Pair } from '../src/fight/pair';
import type { People } from '../src/fight/pair-model';
import { J } from '../src/types';

const aspect = 16 / 9;
function people(...centres: number[]): People {
  const image = centres.map(x => Array.from({ length: 33 }, (_, i) => ({
    x: x + (i === J.leftShoulder ? .05 : i === J.rightShoulder ? -.05 : 0),
    y: i === J.nose ? .15 : i >= J.leftHip ? .7 : .4, z: 0, visibility: .95,
  })));
  return { image, world: image.map((points, i) => points.map(p => ({ ...p, x: (p.x - centres[i]) * 3 }))) };
}
const nose = (pair: Pair) => pair.map(f => f ? Math.round(f.picture![0] * 100 / aspect) : null);

it('assigns the left side of the mirror to player one regardless of detection order', () => {
  const lanes = new PlayerLanes();
  expect(nose(lanes.read(people(.20, .80), 10, aspect))).toEqual([80, 20]);
  expect(nose(lanes.read(people(.79, .21), 60, aspect))).toEqual([79, 21]);
  const partial = people(.78, .22);
  partial.image[0][J.rightShoulder].visibility = .15;
  expect(nose(lanes.read(partial, 110, aspect))).toEqual([null, 22]);
  expect(nose(lanes.read(people(.74), 160, aspect))).toEqual([74, null]);
  expect(lanes.read(people(), 210, aspect)).toEqual([null, null]);
});

it('drops overlapping lanes, the centre line and sudden swaps until reacquired', () => {
  const lanes = new PlayerLanes();
  lanes.read(people(.2, .8), 0, aspect);
  expect(lanes.read(people(.75, .8), 50, aspect)).toEqual([null, null]);
  expect(lanes.read(people(.49, .51), 100, aspect)).toEqual([null, null]);
  expect(lanes.read(people(.56, .44), 150, aspect)).toEqual([null, null]);
  expect(nose(lanes.read(people(.56, .44), 700, aspect))).toEqual([56, 44]);
  expect(lanes.read(people(.56, .44), 690, aspect)).toEqual([null, null]);
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { baseURI: 'https://somatic.test/' });
  const send = vi.fn(), terminate = vi.fn(), on = vi.fn(), failed = vi.fn();
  let instance: MockWorker;
  class MockWorker {
    constructor() { instance = this; }
    postMessage = send;
    terminate = terminate;
    onmessage!: (e: { data: People | 'ready' }) => void;
  }
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal('VideoFrame', class { close() {} });
  const read = watchPair(on, failed);
  const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;
  return { send, terminate, on, failed, read, video, reply: (data: People | 'ready') => instance.onmessage({ data }) };
}

it('sends one picture at a time, drops older camera timestamps and ignores late replies', () => {
  const { send, terminate, on, failed, read, video, reply } = setup();
  read(video, 10);
  expect(send).toHaveBeenCalledTimes(1); // setup only
  reply('ready');
  read(video, 20);
  read(video, 30);
  expect(send).toHaveBeenCalledTimes(2);
  reply(people(.2, .8));
  expect(on.mock.calls[0][0].map((p: Pair[number]) => p?.t)).toEqual([20, 20]);
  read(video, 19);
  read(video, 20);
  read(video, 40);
  expect(send).toHaveBeenCalledTimes(3);
  read.close();
  read.close();
  reply(people(.2, .8));
  vi.advanceTimersByTime(31_000);
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(on).toHaveBeenCalledTimes(1);
  expect(failed).not.toHaveBeenCalled();
});

it('releases a bitmap created after leaving versus mode', async () => {
  const { read, video, send, reply } = setup();
  const close = vi.fn();
  vi.stubGlobal('VideoFrame', undefined);
  vi.stubGlobal('createImageBitmap', async () => ({ close }));
  reply('ready');
  read(video, 100);
  read.close();
  await Promise.resolve();
  expect(close).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledTimes(1);
});
