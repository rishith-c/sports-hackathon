import { FloorTracker } from '../pose';
import { J, type PoseFrame } from '../types';
import type { People, pairModel } from './pair-model';

export type Pair = [PoseFrame | null, PoseFrame | null];

/** Split by the middle of the shoulders in the mirrored preview, never by detection order.
 * If the two bodies overlap or step out, don't give the other player their punches. */
export class PlayerLanes {
  private floors = [new FloorTracker(), new FloorTracker()];
  private last: [number, number] = [-Infinity, -Infinity];
  private centres = [0, 0];

  read({ world, image }: People, t: number, aspect: number): Pair {
    const result: Pair = [null, null];
    const slots: number[][] = [[], []];
    const centre = (i: number) => (image[i][J.leftShoulder].x + image[i][J.rightShoulder].x) / 2;
    for (let i = 0; i < image.length; i++) {
      const p = image[i];
      if (p.length !== 33 || world[i]?.length !== 33) continue;
      if (![J.leftShoulder, J.rightShoulder].every(k =>
        p[k].visibility >= .55 && p[k].x >= 0 && p[k].x <= 1 && p[k].y >= 0 && p[k].y <= 1)) continue;
      const x = centre(i);
      if (Math.abs(x - .5) < .033) continue;
      slots[x > .5 ? 0 : 1].push(i);
    }
    for (let n = 0; n < 2; n++) {
      if (slots[n].length !== 1 || t <= this.last[n]) continue;
      const i = slots[n][0], x = centre(i), elapsed = t - this.last[n];
      if (elapsed > 500) this.floors[n] = new FloorTracker();
      // A jump to another person's shoulder is not the first half of a punch.
      else if (Math.abs(x - this.centres[n]) > .16 + .0003 * elapsed) continue;
      this.last[n] = t; this.centres[n] = x;
      result[n] = this.floors[n].place(t, world[i], image[i], aspect);
    }
    return result;
  }
}

/** Only active in local versus. Skip stale frames and close transferred pictures on both paths. */
export function watchPair(on: (pair: Pair) => void, failed: () => void) {
  const base = new URL('./', document.baseURI).href, lanes = new PlayerLanes();
  let worker: Worker | null = null, ready = false, closed = false, fallback = false;
  let reader: Awaited<ReturnType<typeof pairModel>> | null = null;
  let nextLocal = -Infinity, last = -Infinity, pending = false, aspect = 1, timer: number | undefined;
  function dispose() {
    window.clearTimeout(timer);
    worker?.terminate(); worker = null; reader?.close(); reader = null;
  }
  function close() { closed = true; dispose(); }
  function fail() { if (!closed) { close(); failed(); } }
  async function recover() {
    if (closed || fallback) return;
    fallback = true; dispose(); ready = pending = false;
    timer = window.setTimeout(fail, 15000);
    try {
      const { pairModel } = await import('./pair-model');
      if (closed) return;
      const local = await pairModel(base, false);
      if (closed) { local.close(); return; }
      window.clearTimeout(timer); reader = local; ready = true;
    } catch { fail(); }
  }
  const got = (people: People) => {
    if (closed) return;
    pending = false; window.clearTimeout(timer);
    on(lanes.read(people, last, aspect));
  };
  try {
    const w = worker = new Worker(new URL('./pair-worker.ts', import.meta.url), { type: 'module' });
    w.onerror = w.onmessageerror = () => void recover();
    w.onmessage = ({ data }: MessageEvent<People | 'ready' | 'failed'>) => {
      if (closed || worker !== w) return;
      if (data === 'failed') return void recover();
      if (data === 'ready') { window.clearTimeout(timer); ready = true; }
      else got(data);
    };
    timer = window.setTimeout(recover, 15000);
    w.postMessage({ base });
  } catch { void recover(); }

  const deliver = (picture: VideoFrame | ImageBitmap) => {
    if (closed || !worker) { picture.close(); return; }
    try { worker.postMessage({ picture, t: last }, [picture]); }
    catch { picture.close(); void recover(); }
  };
  function read(video: HTMLVideoElement, t: number) {
    if (closed || !ready || pending || !Number.isFinite(t) || t <= last || !video.videoWidth || !video.videoHeight) return;
    if (reader && t < nextLocal) return;
    last = t; aspect = video.videoWidth / video.videoHeight;
    if (reader) {
      // Leave room for an animation frame between CPU inferences on browsers
      // without a working media worker. Never build a queue of old punches.
      const since = performance.now();
      try { reader.detect(video, t, got); } catch { fail(); }
      nextLocal = t + Math.max(65, performance.now() - since + 14);
      return;
    }
    pending = true;
    timer = window.setTimeout(recover, 4000);
    try {
      if (typeof VideoFrame !== 'undefined') deliver(new VideoFrame(video, { timestamp: Math.round(t * 1000) }));
      else void createImageBitmap(video).then(deliver, recover);
    } catch { void recover(); }
  }
  return Object.assign(read, { close });
}
