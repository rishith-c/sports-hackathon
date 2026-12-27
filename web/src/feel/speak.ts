import { GAP } from './lane';
import { cueKey, has, lane, onVoice, placeOf, player, quietly, sound, voiceOff, voiceOn } from './out';
import type { Uttered } from './player';

/**
 * The coach's voice. speak() says a line now, one voice at a time, and never throws or waits, so it is safe in the frame loop.
 *
 * A line is said sentence by sentence. Each sentence comes from the best source there is: a recording, or else the Mac
 * browser's own offline voice. A sentence that nothing here can say well is left out rather than said wrong.
 */
/** Hears when the voice starts, with its length in milliseconds or null while that is not known, and 0 when it ends or is cut off. */
export { onVoice };

export interface Word { text: string; from: number; to: number }
/** What is being said, for the screen. All times are on the performance.now() clock. */
export interface Caption { text: string; from: number; to: number; words: Word[] }

interface Piece { text: string; buffer: AudioBuffer; place: readonly [number, number] }
interface Line { text: string; pieces: Piece[]; out: Uttered[]; caption: Caption; ends: number; mac: boolean }

/** Quiet between two sentences of the same line. */
const BREATH = 110;
/** A line that would come later than this no longer fits what the body is doing. */
const PATIENCE = 1500;
/** Recordings whose words are a little different. The caption shows what is really said. */
const NEAR: Record<string, [clip: string, words: string]> = {
  lower: ['go lower', 'Go lower'], 'a little lower': ['go a little lower', 'Go a little lower'], 'now go': ['go', 'Go'], 'good now go': ['go', 'Go'], 'thats it go': ['go', 'Go'],
  'there now go': ['go', 'Go'], 'last one': ['last-one', 'Last one'], 'nice set': ['nice-set', 'Nice set'], slower: ['slower with control', 'Slower, with control'], 'hips up': ['lift your hips', 'Lift your hips'],
};

let line: Line | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;

const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).map((s) => s.trim()).filter(Boolean);
const guess = (text: string) => 220 + text.length * 58;

function find(sentence: string): Piece | null {
  const number = /^(\d+)\.?$/.exec(sentence), key = number ? `n${number[1]}` : cueKey(sentence), [clip, text] = has(key) ? [key, sentence] : NEAR[key] ?? [key, sentence];
  const buffer = has(clip) ? player.recording(clip) : undefined;
  return buffer ? { text, buffer, place: placeOf(clip) } : null;
}

/** When the voice is free again. */
export const until = () => (line ? line.ends : -Infinity);

/** Quiet now. The last few milliseconds fade, so it does not click. */
export function hush() {
  clearTimeout(waiting);
  if (!line) return;
  if (line.mac) speechSynthesis.cancel();
  line.out.forEach((o) => o.stop());
  line = null;
  voiceOff();
}

/** The player starts or stops talking. The coach stops at the next word, and says nothing while the player talks. */
export function playerTalks(talking: boolean) {
  sound.listening = talking;
  if (!talking) return;
  quietly(() => {
    clearTimeout(waiting);
    const now = performance.now(), on = line?.out.find((o) => o.from <= now && o.to > now);
    const left = line ? (on && !line.mac ? on.finish() - now : 0) : player.letFinish();
    line?.out.filter((o) => o !== on).forEach((o) => o.stop());
    if (line) line.ends = now + left;
    if (left > 0) voiceOn(left); else { hush(); lane.stop(); }
  });
}

/**
 * Says a line and gives back how long it will take, in milliseconds, or 0 when it stays quiet. `urgent` cuts off what is being
 * said. Other lines wait for their turn, but not for long. `at` is when it should be heard. Empty text means: be quiet now.
 */
export function speak(text: string, { urgent = false, at }: { urgent?: boolean; at?: number } = {}): number {
  try {
    if (!text) return hush(), 0;
    if (!sound.on || sound.listening) return 0;
    clearTimeout(waiting);
    const now = performance.now(), free = Math.max(until(), lane.until) + GAP;
    if (urgent) { hush(); lane.stop(); } else if (free > now) {
      if (free - now > PATIENCE) return 0;
      waiting = setTimeout(() => speak(text), free - now);
      return free - now + guess(text);
    }
    return say(text, at);
  } catch (e) {
    console.warn('Somatic could not say it:', e);
    return 0;
  }
}

function say(text: string, at?: number): number {
  const pieces = sentences(text).map(find).filter((p) => p !== null);
  if (!pieces.length) return mac(text);
  const said: Line = { text, pieces, out: [], caption: { text: '', from: 0, to: 0, words: [] }, ends: 0, mac: false };
  let next = at !== undefined && at > performance.now() ? at : undefined;
  for (const p of pieces) {
    const o = player.utter(p.buffer, p.place, next);
    if (!o) return 0;
    said.out.push(o);
    said.ends = o.to;
    next = o.to + BREATH;
    write(said.caption, p.text, o.from, o.to);
  }
  line = said;
  const ms = said.ends - performance.now();
  voiceOn(ms);
  return ms;
}

/** Adds words to a caption. A longer word gets more of the time. */
function write(c: Caption, text: string, from: number, to: number) {
  const words = text.split(/\s+/), size = (w: string) => 2 + w.replace(/\W/g, '').length, all = words.reduce((a, w) => a + size(w), 0);
  let t = from;
  for (const w of words) c.words.push({ text: w, from: t, to: (t += ((to - from) * size(w)) / all) });
  c.text = c.text ? `${c.text} ${text}` : text;
  c.from ||= from;
  c.to = to;
}

/** The Mac's own voice, only one that works without internet. */
function mac(text: string): number {
  if (typeof speechSynthesis === 'undefined') return 0;
  const own = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en')), voice = own.find((v) => v.name.startsWith('Samantha')) ?? own.find((v) => v.default) ?? own[0];
  if (!voice) return 0;
  const u = new SpeechSynthesisUtterance(text), from = performance.now(), ms = guess(text), said: Line = { text, pieces: [], out: [], caption: { text: '', from: 0, to: 0, words: [] }, ends: from + ms, mac: true };
  u.voice = voice;
  u.onend = () => { if (line === said) { line = null; voiceOff(); } };
  write(said.caption, text, from, from + ms);
  line = said;
  speechSynthesis.speak(u);
  // Nobody knows how long the Mac takes, so its own end tells.
  voiceOn(null);
  return ms;
}

/** How loud the coach speaks right now, 0 to 1, for the avatar's visor. The Mac's own voice cannot be measured: it gives a steady half. */
export function level(): number {
  try {
    return line?.mac ? 0.5 : player.level();
  } catch {
    return 0;
  }
}

/** The words being said and when each one is heard, or null while the coach is quiet. */
export function caption(now = performance.now()): Caption | null {
  return line && now < line.ends + 400 ? line.caption : null;
}
