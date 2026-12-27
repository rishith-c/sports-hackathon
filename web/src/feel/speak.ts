import { GAP } from './lane';
import { make, type Made, warm } from './live';
import { cueKey, has, lane, onVoice, placeOf, player, quietly, sound, voiceOff, voiceOn } from './out';
import type { Uttered } from './player';
import { studioFails, studioMakes, studioStops, voice } from './studio';

/** Hears when the voice starts, with its length in milliseconds or null while that is not known, and 0 when it ends or is cut off. */
export { onVoice, warm };

/**
 * The coach's voice. speak() says a line now, one voice at a time, and never throws or waits, so it is safe in the frame loop.
 *
 * A line is said sentence by sentence. What the coach says in the game was made ahead and starts at once. A new sentence is
 * made while the one before it is being said: by VoiceStudio on our own server, or where there is no such server by Kokoro in the
 * page. When Kokoro is not there either, the browser's own offline voice says the whole line.
 */
export interface Word { text: string; from: number; to: number }
/** What is being said, for the screen. All times are on the performance.now() clock. */
export interface Caption { text: string; from: number; to: number; words: Word[] }

type Source = Made | Promise<Made | null>;
interface Line {
  todo: { text: string; made: Source | null }[];
  out: Uttered[];
  caption: Caption;
  at?: number;
  ends: number;
  /** Waits for Kokoro to finish a sentence. */
  pending: boolean;
  /** The Mac's own voice says it. Then nobody knows the end before it comes. */
  mac: boolean;
}

/** Quiet between two sentences of the same line. */
const BREATH = 110;
/** A line that would come later than this no longer fits what the body is doing. */
const PATIENCE = 1500;
/** Longest silence while Kokoro makes a sentence. Then the Mac's own voice says it. */
const SLOW = 2000;
/** VoiceStudio gets longer. Such a sentence is advice after a jump, while the player walks back. */
const STUDIO_SLOW = 9000;

let line: Line | null = null;
/** What is said next. `kept` is the rest of an answer: it waits as long as it takes. */
let next: { text: string; kept: boolean; timer?: ReturnType<typeof setTimeout> } | null = null;

// Chrome fills its list of voices only after the first time it is asked.
quietly(() => speechSynthesis.getVoices());

const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).map((s) => s.trim()).filter(Boolean);
const guess = (text: string) => 220 + text.length * 58;

/** The recording of a sentence, or the promise of one, or null. */
function find(sentence: string): Source | null {
  const number = /^(\d+)\.?$/.exec(sentence), clip = number ? `n${number[1]}` : cueKey(sentence), buffer = has(clip) ? player.recording(clip) : undefined;
  return buffer ? { buffer, place: placeOf(clip) } : voice.studio ? studioMakes(sentence) : make(sentence);
}

/** When the line being said is over. The Mac can take longer than the guess, but not forever. */
function ends(): number {
  if (!line) return -Infinity;
  const now = performance.now();
  if (line.todo.length) return Math.max(line.ends, now) + line.todo.reduce((all, s) => all + guess(s.text), 0);
  return line.mac && now < line.ends + 8000 ? Math.max(line.ends, now + 60) : line.ends;
}
/** When the voice is free again, with everything that waits. */
export const until = () => (next ? Math.max(ends(), performance.now()) + GAP + guess(next.text) : ends());

function drop() {
  clearTimeout(next?.timer);
  next = null;
}

/** Quiet now. The last few milliseconds fade, so it does not click. */
export function hush() {
  drop();
  const was = line;
  line = null;
  if (!was) return;
  studioStops();
  if (was.mac) speechSynthesis.cancel();
  was.out.forEach((o) => o.stop());
  voiceOff();
}

/** The player starts or stops talking. The coach stops at the next word, and says nothing while the player talks. */
export function playerTalks(talking: boolean) {
  sound.listening = talking;
  if (!talking) return;
  quietly(() => {
    drop();
    const now = performance.now(), on = line?.out.find((o) => o.from <= now && o.to > now);
    const left = line ? (on && !line.mac ? on.finish() - now : 0) : player.letFinish();
    line?.out.filter((o) => o !== on).forEach((o) => o.stop());
    if (line) { line.todo = []; line.ends = now + left; studioStops(); }
    if (left > 0) voiceOn(left); else { hush(); lane.stop(); }
  });
}

/**
 * Says a line and gives back about how long it will take, in milliseconds, or 0 when it stays quiet. `urgent` cuts off what is
 * being said. Other lines wait for their turn, but not for long. `more` is the next part of an answer that grows while it is
 * said: it comes right behind the part before it, however long that takes. `at` is when it should be heard. Empty text means:
 * be quiet now.
 */
export function speak(text: string, { urgent = false, more = false, at }: { urgent?: boolean; more?: boolean; at?: number } = {}): number {
  try {
    text = text.trim();
    if (!text) return more || hush(), 0;
    if (!sound.on || sound.listening) return 0;
    if (urgent) { hush(); lane.stop(); return say(text, at); }
    if (more && next) { next.text = `${/[.?!]$/.test(next.text) ? next.text : `${next.text}.`} ${text}`; next.kept = true; return guess(text); }
    const free = Math.max(ends(), lane.until) - performance.now();
    if (free <= -GAP) return say(text, at);
    if (more) {
      // Right behind the sentence before it, on the sound's own clock.
      const parts = line && !line.mac && ends() > Math.max(performance.now(), lane.until) ? sentences(text).map((t) => ({ text: t, made: find(t) })) : [];
      if (parts.length && parts.every((s) => s.made)) { line!.todo.push(...parts); run(line!); return guess(text); }
    } else if (free + GAP > PATIENCE || next?.kept) return 0;
    drop();
    next = { text, kept: more };
    wait();
    return free + GAP + guess(text);
  } catch (e) {
    console.warn('Somatic could not say it:', e);
    return 0;
  }
}

/** Says what waits as soon as the voice is free. Looks again, because a line can take longer than thought. */
function wait() {
  if (!next) return;
  clearTimeout(next.timer);
  const left = Math.max(ends(), lane.until) + GAP - performance.now();
  if (left > 0) return void (next.timer = setTimeout(() => quietly(wait), left));
  const { text } = next;
  next = null;
  say(text);
}

function say(text: string, at?: number): number {
  const todo = sentences(text).map((t) => ({ text: t, made: find(t) }));
  const l: Line = line = { todo, out: [], caption: { text: '', from: 0, to: 0, words: [] }, at, ends: 0, pending: false, mac: false };
  // One voice for the whole line, unless the Mac has none. Then what was recorded has to do.
  if (voice.studio === false) {
    if (todo.some((s) => !s.made) && mac(l, text)) return guess(text);
    l.todo = todo.filter((s) => s.made);
  }
  const ms = l.todo.reduce((all, s) => all + BREATH + (!s.made || s.made instanceof Promise ? guess(s.text) : s.made.place[1]), -BREATH);
  run(l);
  return line === l && (l.out.length || l.pending) ? ms : (line = null, 0);
}

/** Puts every sentence that is ready behind the one before it. */
function run(l: Line) {
  if (line !== l || l.pending) return;
  while (l.todo.length) {
    const { text, made } = l.todo[0];
    if (made instanceof Promise) {
      l.pending = true;
      const late = new Promise<null>((done) => setTimeout(done, Math.max(0, l.ends - performance.now()) + (voice.studio ? STUDIO_SLOW : SLOW), null));
      void Promise.race([made, late]).then((m) => { l.pending = false; if (l.todo.length) l.todo[0].made = m; quietly(() => run(l)); });
      break;
    }
    if (!made) {
      // Kokoro broke or is too slow. The Mac says the rest, but only after what is still being said.
      const left = l.out.length ? l.ends + BREATH - performance.now() : 0;
      if (left > 0) {
        l.pending = true;
        setTimeout(() => { l.pending = false; quietly(() => run(l)); }, left);
        break;
      }
      if (voice.studio) { studioFails(); void player.load(false).catch(() => {}); }
      if (mac(l, l.todo.splice(0).map((s) => s.text).join(' '))) return;
      break;
    }
    l.todo.shift();
    const o = player.utter(made.buffer, made.place, l.out.length ? l.ends + BREATH : l.at);
    // The browser has not allowed sound yet.
    if (!o) return void (line = null);
    l.out.push(o);
    l.ends = o.to;
    write(l.caption, text, o.from, o.to);
  }
  const left = l.ends - performance.now();
  if (l.todo.length) { if (l.out.length) voiceOn(null); } else if (left > 0) voiceOn(left); else voiceOff();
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

/** The Mac's own voice, only one that works without internet. False when there is none. */
function mac(l: Line, text: string): boolean {
  const all = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en'));
  const voice = all.find((v) => v.name.startsWith('Samantha')) ?? all.find((v) => v.default) ?? all[0];
  if (!voice) return false;
  const u = new SpeechSynthesisUtterance(text), from = Math.max(performance.now(), l.ends);
  l.mac = true;
  l.todo = [];
  l.ends = from + guess(text);
  u.voice = voice;
  u.onend = u.onerror = () => {
    if (line !== l) return;
    line = null;
    voiceOff();
    wait();
  };
  write(l.caption, text, from, l.ends);
  speechSynthesis.speak(u);
  // Its own end tells.
  voiceOn(null);
  return true;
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
