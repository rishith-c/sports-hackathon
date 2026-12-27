/** A tiny copy of what a video shows now: 32 x 18 dots in red, green, blue and alpha. */
export type Tiny = Uint8ClampedArray;

/** After this long without an answer the page makes the copies itself, as it did before. */
const SILENT_MS = 2500;
let worker: Worker | null = null, broken = false, g: CanvasRenderingContext2D | null = null;
/** One at a time, so that every answer belongs to the picture that was asked about. */
let line: Promise<unknown> = Promise.resolve();

function here(video: HTMLVideoElement): Tiny {
  if (!g) { const c = document.createElement('canvas'); c.width = 32; c.height = 18; g = c.getContext('2d', { willReadFrequently: true })!; }
  g.drawImage(video, 0, 0, 32, 18);
  return g.getImageData(0, 0, 32, 18).data;
}

function there(video: HTMLVideoElement): Promise<Tiny | null> {
  return new Promise((done) => {
    let timer = 0;
    const end = (tiny: Tiny | null) => {
      clearTimeout(timer);
      if (!tiny) { broken = true; worker?.terminate(); worker = null; }
      done(tiny);
    };
    try {
      worker ??= new Worker(new URL('./glance.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => end(data);
      worker.onerror = worker.onmessageerror = () => end(null);
      timer = window.setTimeout(() => end(null), SILENT_MS);
      const picture = new VideoFrame(video, { timestamp: 0 });
      worker.postMessage(picture, [picture]);
    } catch { end(null); }
  });
}

/** Made in a thread of its own where the browser can do that. */
export function glance(video: HTMLVideoElement): Promise<Tiny> {
  const next = line.then(async () => {
    const able = !broken && typeof Worker !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
    return (able && (await there(video))) || here(video);
  });
  line = next.catch(() => {});
  return next;
}

/** Average brightness, 0 to 1. */
export function brightness(tiny: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < tiny.length; i += 4) sum += tiny[i] * 0.21 + tiny[i + 1] * 0.72 + tiny[i + 2] * 0.07;
  return sum / (tiny.length / 4) / 255;
}
