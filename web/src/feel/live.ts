import type { Answer, Ask, Start } from './kokoro';

/** Kokoro in the page, for sentences that were not made ahead. Everything it needs is on this Mac, in public/voice/. */
export interface Made { buffer: AudioBuffer; place: readonly [number, number] }

const VOICE = 'am_michael';
let worker: Worker | null = null;
let state: 'off' | 'loading' | 'ready' | 'failed' = 'off';
let count = 0;
const asked = new Map<number, (made: Made | null) => void>();
const kept = new Map<string, Promise<Made | null>>();

/**
 * Loads it, in a worker, on the graphics chip. Call it on the first screen, not in a game: it takes about 8 s. Without the files,
 * without a graphics chip, or when it fails, the Mac's own voice speaks.
 *
 * Measured in Chrome beside the 3D gym while other programs used the Mac too: a new sentence starts after 0.5 to 1.2 s, and after
 * 1.2 to 12 s when the Mac was overloaded, with the gym at half its speed. On the processor ('wasm') it took 8 to 33 s, so that is
 * only here to measure it. speak() does not wait longer than 2 s.
 */
export function warm(device: Start['device'] = 'webgpu') {
  if (state !== 'off') return;
  if (device === 'webgpu' && !('gpu' in navigator)) return void (state = 'failed');
  state = 'loading';
  worker = new Worker(new URL('./kokoro.ts', import.meta.url), { type: 'module' });
  worker.onerror = fail;
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if ('failed' in data) return fail(data.failed);
    if ('ready' in data) return void (state = 'ready');
    const buffer = new AudioBuffer({ length: data.audio.length, sampleRate: 24000 });
    buffer.copyToChannel(data.audio, 0);
    asked.get(data.id)?.({ buffer, place: [0, buffer.duration * 1000] });
    asked.delete(data.id);
  };
  worker.postMessage({ base: new URL(import.meta.env.BASE_URL, location.href).href, device, voice: VOICE } satisfies Start);
}

function fail(why: unknown) {
  console.warn('Somatic speaks with the Mac’s own voice:', why);
  state = 'failed';
  worker?.terminate();
  worker = null;
  asked.forEach((done) => done(null));
  asked.clear();
  kept.clear();
}

/** Null when Kokoro is not loaded. */
export function make(text: string): Promise<Made | null> | null {
  if (state !== 'ready') return null;
  const had = kept.get(text);
  if (had) return had;
  const made = new Promise<Made | null>((done) => { asked.set(++count, done); worker!.postMessage({ id: count, text } satisfies Ask); });
  kept.set(text, made);
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return made;
}
