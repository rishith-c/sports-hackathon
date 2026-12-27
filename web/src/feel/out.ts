import { NUMBERS, WORDS } from './clips';
import { Lane } from './lane';
import { Player } from './player';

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
};

/** Where each recorded line is: [start, length] in milliseconds. */
export const placeOf = (clip: string) => WORDS[clip] ?? NUMBERS[clip];
export const has = (clip: string) => Object.hasOwn(WORDS, clip) || Object.hasOwn(NUMBERS, clip);
/** Cues are filed by their own sentence. */
export const cueKey = (text: string) => text.toLowerCase().replace(/[^a-z ]/g, '').trim();

export const lane = new Lane({
  now: () => performance.now(),
  after(ms, fn) {
    const t = setTimeout(() => quietly(fn), ms);
    return () => clearTimeout(t);
  },
  length: (clip) => placeOf(clip)[1],
  play: (clip) => player.say(clip),
  hush: () => player.hush(),
});
