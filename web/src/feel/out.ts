import { Lane } from './lane';
import { Player } from './player';
import { voice } from './studio';

/** The one way out for sound. feel.* and speak() share it, so there is only ever one voice. */
export const player = new Player();

export function quietly<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

export const SAVED = 'somatic.sound';
export const sound = {
  on: quietly(() => localStorage.getItem(SAVED)) !== 'off',
  /** The live coach does the talking: feel.* keeps its sounds and leaves the words to speak(). */
  live: false,
  /** The player is talking. The coach listens, so nobody says a word. */
  listening: false,
};

type Heard = (ms: number | null) => void;
const listeners = new Set<Heard>();
let sounding = false, ending: ReturnType<typeof setTimeout> | undefined;
/** The voice starts, for this long, or null when nobody knows yet. Every spoken word goes through here, from feel.* too. */
export function voiceOn(ms: number | null) {
  clearTimeout(ending);
  sounding = true;
  if (ms !== null) ending = setTimeout(voiceOff, ms);
  listeners.forEach((cb) => quietly(() => cb(ms)));
}
export function voiceOff() {
  clearTimeout(ending);
  if (!sounding) return;
  sounding = false;
  listeners.forEach((cb) => quietly(() => cb(0)));
}
export function onVoice(cb: Heard): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Where each recorded line is: [start, length] in milliseconds. */
export const placeOf = (clip: string) => voice.words[clip] ?? voice.numbers[clip];
export const has = (clip: string) => Object.hasOwn(voice.words, clip) || Object.hasOwn(voice.numbers, clip);
/** Cues are filed by their own sentence. */
export const cueKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();

export const lane = new Lane({
  now: () => performance.now(),
  after(ms, fn) {
    const t = setTimeout(() => quietly(fn), ms);
    return () => clearTimeout(t);
  },
  length: (clip) => placeOf(clip)[1],
  play(clip) {
    if (sound.listening) return;
    player.say(clip);
    voiceOn(placeOf(clip)[1]);
  },
  hush() {
    player.hush();
    voiceOff();
  },
});
