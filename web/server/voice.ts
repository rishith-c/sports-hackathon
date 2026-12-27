import { type ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/**
 * The coach's voice for sentences that nobody could make ahead: a sentence in, a WAV out. VoiceStudio's own program runs here on
 * the Mac, offline. It stays loaded and says one sentence at a time.
 *
 * The voice is the narrator of Rishith's films (voice/coach.wav), which he approved. The model invented it from a description, so it is
 * nobody's real voice. The settings are those of his films too, only a little faster and livelier.
 * The model's licence is CC-BY-NC: not for anything that is sold, and not for adverts.
 */
const STUDIO = process.env.VOICE_STUDIO ?? join(homedir(), 'Developer/motion-remix/remake/voice/studio');
/** As in the films. Half of them, with a shorter sample of the voice, was twice as fast, and he found it robotic. */
const STEPS = 32, SEED = 42;
/** The films' sound: warm below, clear above, even. And 1.1 times faster, which is how a coach talks. */
const SOUND = 'atempo=1.1,highpass=f=65,equalizer=f=130:t=q:w=1:g=2.5,equalizer=f=4200:t=q:w=1:g=2,acompressor=threshold=.12:ratio=3:attack=8:release=120';
/** A sentence is about 20 words at most. The page splits longer lines. */
export const MAX_WORDS = 45;
/** Nobody asked for so long: the program ends and gives back its 1.6 GB. A page where the coach speaks keeps it awake. */
const IDLE_MS = 60 * 60_000;
/** It hangs. On a busy Mac one sentence took 25 s, and the first one also waits for the voice to load. */
const STUCK_MS = 60_000;
const RATE = 24000;

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const hasVoice = () => ['ov', 'omnivoice-base-BF16.gguf', 'omnivoice-tokenizer-BF16.gguf'].every((f) => existsSync(join(STUDIO, f)));

/** One line of plain words, or null. The program takes a new line as the end of the text. */
export function readLine(ask: unknown): string | null {
  const text = (ask as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') return null;
  const line = text.replace(/[\u0000-\u001f\u007f<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line && /[a-z0-9]/i.test(line) && line.length <= 400 && line.split(' ').length <= MAX_WORDS ? line : null;
}

/** Cuts the quiet ends off, brings it to the level of the recorded lines, and puts it in a WAV. */
export function finish(pcm: Buffer): Buffer {
  const n = pcm.length >> 1, x = new Float32Array(n);
  let top = 0;
  for (let i = 0; i < n; i++) { x[i] = pcm.readInt16LE(i * 2) / 32768; top = Math.max(top, Math.abs(x[i])); }
  const loud = (v: number) => Math.abs(v) > 0.02 * top, first = x.findIndex(loud);
  let last = n - 1;
  while (last > first && !loud(x[last])) last--;
  if (first < 0) throw new Error('no sound');
  const part = x.subarray(Math.max(0, first - RATE * 0.012), Math.min(n, last + RATE * 0.05)), said = part.filter((v) => Math.abs(v) > 0.1 * top);
  const gain = 0.2 / Math.sqrt(said.reduce((sum, v) => sum + v * v, 0) / said.length), wav = Buffer.alloc(44 + part.length * 2);
  // Loud tops are rounded, not cut, so nothing crackles.
  const round = (v: number) => (Math.abs(v) < 0.5 ? v : Math.sign(v) * (0.5 + 0.35 * Math.tanh((Math.abs(v) - 0.5) / 0.35)));
  part.forEach((v, i) => wav.writeInt16LE(Math.round(round(v * gain) * 32767), 44 + i * 2));
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(part.length * 2, 40);
  return wav;
}

/** Through the films' sound chain. Without ffmpeg, or when it hangs, it is the same voice, slower and duller. */
const shaped = (pcm: Buffer) => new Promise<Buffer>((done) => {
  const raw = ['-f', 's16le', '-ar', String(RATE), '-ac', '1'];
  const p = execFile('ffmpeg', ['-v', 'error', ...raw, '-i', 'pipe:0', '-af', SOUND, ...raw, 'pipe:1'], { encoding: 'buffer', maxBuffer: 16e6, timeout: 4000, killSignal: 'SIGKILL' }, (e, out) => done(e ? pcm : out));
  p.stdin!.on('error', () => {});
  p.stdin!.end(pcm);
});

interface Running { program: ChildProcessWithoutNullStreams; sound: Buffer[]; done: ((error?: Error) => void) | null }
let running: Running | null = null, idle: ReturnType<typeof setTimeout> | undefined, last: Promise<unknown> = Promise.resolve();

export function stopVoice() {
  clearTimeout(idle);
  running?.program.kill();
  running = null;
}

function start(): Running {
  const model = (f: string) => join(STUDIO, f);
  const program = spawn(model('ov'), ['--model', model('omnivoice-base-BF16.gguf'), '--codec', model('omnivoice-tokenizer-BF16.gguf'), '--lang', 'en', '--seed', String(SEED),
    '--ref-wav', here('./voice/coach.wav'), '--ref-text', here('./voice/coach.txt'), '--steps', String(STEPS), '--stream-by-line', '-o', '-']);
  const me: Running = { program, sound: [], done: null };
  const over = (e: Error) => { if (running === me) running = null; me.done?.(e); };
  program.stdout.on('data', (b: Buffer) => me.sound.push(b));
  program.stdin.on('error', () => {});
  program.on('error', over).on('exit', () => over(new Error('the voice stopped')));
  createInterface(program.stderr).on('line', (l) => {
    // The last bytes can still be on their way through the pipe.
    if (l.includes('[TTS-Stream] Done')) setTimeout(() => me.done?.(), 40);
  });
  return me;
}

/** Says one sentence after the other. One that nobody wants any more is left out when its turn comes. */
export function sayLine(text: string, signal?: AbortSignal): Promise<Buffer> {
  const mine = last.then(async () => {
    signal?.throwIfAborted();
    clearTimeout(idle);
    const me = running ??= start();
    me.sound = [];
    let slow: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        me.done = (e) => (e ? reject(e) : resolve());
        slow = setTimeout(() => { stopVoice(); reject(new Error('the voice is too slow')); }, STUCK_MS);
        // An empty line makes it start now, not when the next text comes.
        me.program.stdin.write(`${text}\n\n`);
      });
      // It writes a WAV header without a length first.
      return finish(await shaped(Buffer.concat(me.sound).subarray(44)));
    } finally {
      clearTimeout(slow);
      me.done = null;
      idle = setTimeout(stopVoice, IDLE_MS);
      idle.unref?.();
    }
  });
  last = mine.catch(() => {});
  return mine;
}

let warm: Promise<boolean> | null = null;
/** Loads the voice. True when it can speak. */
export const warmVoice = (): Promise<boolean> => {
  if (!hasVoice()) return Promise.resolve(false);
  if (running && warm) return warm;
  return warm = sayLine('Ready when you are.').then(() => true, () => false);
};
