// The package's own browser file, by path: a normal import makes Vite rebuild its packages and reload every open page.
// @ts-expect-error It comes without types under this path.
import { env, KokoroTTS } from '../../node_modules/kokoro-js/dist/kokoro.web.js';

/**
 * Kokoro, an open voice with 82 million parameters (Apache 2.0), in a worker so the picture never waits for it.
 * Everything comes from this Mac: public/voice/, filled by scripts/voice.mjs. Nothing is fetched from the internet.
 */
export interface Ask { id: number; text: string }
export interface Start { base: string; device: 'webgpu' | 'wasm'; voice: string }
export type Answer = { ready: number; device: string } | { failed: string } | { id: number; audio: Float32Array<ArrayBuffer>; ms: number };

const HOME = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const RATE = 24000;
let tts: { generate(text: string, o: { voice: string }): Promise<{ audio: Float32Array<ArrayBuffer> }> } | null = null;
let voice = '';
/** One at a time, in the order they were asked for. */
let turn: Promise<unknown> = Promise.resolve();

/** The worker itself. Typed here, because the worker's own types would mix with the page's in every other file. */
const me = self as unknown as { postMessage(a: Answer, move: Transferable[]): void; onmessage: ((e: MessageEvent<Start | Ask>) => void) | null };
const send = (a: Answer, move: Transferable[] = []) => me.postMessage(a, move);

me.onmessage = ({ data }) => {
  turn = turn.then(() => ('base' in data ? start(data) : make(data))).catch((e) => send({ failed: String(e) }));
};

async function start({ base, device, voice: name }: Start) {
  const t = performance.now(), real = self.fetch.bind(self);
  // The package asks Hugging Face. Those files are here, and anything else is refused.
  self.fetch = (what, how) => {
    const url = String(what instanceof Request ? what.url : what);
    if (url.startsWith(HOME)) return real(`${base}voice/kokoro/${url.slice(HOME.length)}`, how);
    return new URL(url, base).origin === new URL(base).origin || url.startsWith('blob:') || url.startsWith('data:') ? real(what, how) : Promise.reject(new Error(`Not from this Mac: ${url}`));
  };
  // The files are on this disk already, so the package gets a store that keeps nothing: no second copy of 326 MB.
  Object.defineProperty(self, 'caches', { value: { open: async () => ({ match: async () => undefined, put: async () => {} }) } });
  env.wasmPaths = `${base}voice/ort/`;
  voice = name;
  tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device });
  // The first line builds the shaders and is slow, so nobody has to wait for it.
  await tts!.generate('Good, now go.', { voice });
  send({ ready: performance.now() - t, device });
}

async function make({ id, text }: Ask) {
  const t = performance.now(), raw = (await tts!.generate(text, { voice })).audio;
  // Kokoro starts with up to 0.4 s of silence. That is time the player waits.
  const top = raw.reduce((a, v) => Math.max(a, Math.abs(v)), 0) * 0.02, first = raw.findIndex((v) => Math.abs(v) > top);
  let last = raw.length - 1;
  while (last > first && Math.abs(raw[last]) <= top) last--;
  const audio = raw.slice(Math.max(0, first - RATE * 0.015), last + RATE * 0.06);
  send({ id, audio, ms: performance.now() - t }, [audio.buffer]);
}
