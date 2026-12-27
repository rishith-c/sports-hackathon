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
 * Loads it, in a worker. Call it when a conversation may come. Without the files, or when it fails, the Mac's own voice speaks.
 * It runs on the processor. On the graphics chip it is quicker alone, but beside the 3D gym it took 48 s to load and the gym fell
 * to 7 pictures a second.
 */
export function warm(device: Start['device'] = 'wasm') {
  if (state !== 'off') return;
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
