import { GAP } from './lane';
import { cueKey, lane, onVoice, player, quietly, sound, voiceOff, voiceOn } from './out';
import type { Uttered } from './player';
import { has, type Made, placeOf, studioMakes, studioStops, studioWakes } from './studio';

/** Hears when the voice starts, with its length in milliseconds or null while that is not known, and 0 when it ends or is cut off. */
export { onVoice };

/**
 * The coach's voice. speak() says a line now, one voice at a time, and never throws or waits, so it is safe in the frame loop.
 *
 * A line is said piece by piece. What the coach says in the game was made ahead and starts at once. A new sentence is made by our
 * own server while the one before it is being said. The coach's own line does not wait for one: it is said without it. Only
 * Astra's advice may come later. There is only this one voice: what it cannot say stays a caption, and no other voice says it.
 */
export interface Word { text: string; from: number; to: number }
/** What is being said, for the screen. All times are on the performance.now() clock. */
export interface Caption { text: string; from: number; to: number; words: Word[] }

interface Sentence { text: string; made: Made | Promise<Made | null> | null; patient: boolean }
interface Line {
  text: string;
  todo: Sentence[];
  out: Uttered[];
  caption: Caption;
  at?: number;
  /** When it should have been heard, and when its turn came. */
  wanted: number;
  began: number;
  ends: number;
  /** Waits for a sentence that is still being made. */
  pending: boolean;
}

/** Quiet between two sentences of the same line. */
const BREATH = 110;
/** A line that would wait longer than this for its turn is not taken. */
const PATIENCE = 1500;
/** A piece of the coach's own line that is not there after this is left out. The rest is said without it. */
const PIECE = 700;
/** A line older than this no longer fits what the body is doing, and is never said. */
const OLD = 2500;
/** Longest silence while a sentence of Astra's advice is made. */
const SLOW = 9000;

let line: Line | null = null;
/** What is said next. `kept` is the rest of an answer: it waits as long as it takes. */
let next: { text: string; kept: boolean; wanted: number; timer?: ReturnType<typeof setTimeout> } | null = null;

const guess = (text: string) => 220 + text.length * 58;
const blank = (): Caption => ({ text: '', from: 0, to: 0, words: [] });

/** The server takes 200 letters at a time. A longer sentence is cut at its commas. */
const cut = (s: string) => (s.length <= 200 ? [s] : s.split(/(?<=[,;:])\s+/).reduce<string[]>((all, p) => (all.length && all[all.length - 1].length + p.length < 200 ? [...all.slice(0, -1), `${all[all.length - 1]} ${p}`] : [...all, p]), []));

/** The sentences of a text, each with its recording or the promise of one. */
const parts = (text: string, patient: boolean): Sentence[] => text.split(/(?<=[.?!])\s+/).map((s) => s.trim()).filter(Boolean).flatMap(cut).map((s) => {
  const number = /^(\d+)\.?$/.exec(s), clip = number ? `n${number[1]}` : cueKey(s), buffer = has(clip) ? player.recording() : undefined;
  return { text: s, made: buffer ? { buffer, place: placeOf(clip) } : studioMakes(s), patient };
});

/** When the line being said is over. */
function ends(): number {
  if (!line) return -Infinity;
  return line.todo.length ? Math.max(line.ends, performance.now()) + line.todo.reduce((all, s) => all + guess(s.text), 0) : line.ends;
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
    const left = line ? (on ? on.finish() - now : 0) : player.letFinish();
    line?.out.filter((o) => o !== on).forEach((o) => o.stop());
    if (line) { line.todo = []; line.ends = now + left; studioStops(); }
    if (left > 0) voiceOn(left); else { hush(); lane.stop(); }
  });
}

/**
 * Says a line and gives back about how long it will take, in milliseconds, or 0 when it stays quiet. `urgent` cuts off what is
 * being said. Other lines wait for their turn, but not for long. `more` is the next part of an answer that grows while it is
 * said: it comes right behind the part before it, and may come late. `at` is when it should be heard. Empty text means: be
 * quiet now.
 */
export function speak(text: string, { urgent = false, more = false, at }: { urgent?: boolean; more?: boolean; at?: number } = {}): number {
  try {
    text = text.trim();
    if (!text) return (more && !urgent) || hush(), 0;
    if (!sound.on || sound.listening) return 0;
    if (urgent) { hush(); lane.stop(); return start(text, more, at); }
    if (more && next) { next.text = `${/[.?!]$/.test(next.text) ? next.text : `${next.text}.`} ${text}`; next.kept = true; return guess(text); }
    const free = Math.max(ends(), lane.until) - performance.now();
    if (free <= -GAP) return start(text, more, at);
    if (more) {
      // Right behind the sentence before it, on the sound's own clock.
      if (line && ends() > Math.max(performance.now(), lane.until)) { line.text += ` ${text}`; line.todo.push(...parts(text, true)); run(line); return guess(text); }
    } else if (free + GAP > PATIENCE || next?.kept) return 0;
    drop();
    next = { text, kept: more, wanted: performance.now() };
    wait();
    return free + GAP + guess(text);
  } catch (e) {
    console.warn('Somatic could not say it:', e);
    return 0;
  }
}

/** Advice in whole sentences, like Astra's after a jump. It is never too late: it waits for its turn, and for its sound. */
export const say = (text: string, { urgent = false } = {}) => speak(text, { urgent, more: true });

/** Says what waits as soon as the voice is free. Looks again, because a line can take longer than thought. */
function wait() {
  if (!next) return;
  clearTimeout(next.timer);
  const left = Math.max(ends(), lane.until) + GAP - performance.now();
  if (left > 0) return void (next.timer = setTimeout(() => quietly(wait), left));
  const { text, kept, wanted } = next;
  next = null;
  if (kept || performance.now() - wanted <= OLD) start(text, kept, undefined, wanted);
}

function start(text: string, patient: boolean, at?: number, wanted = at ?? performance.now()): number {
  studioWakes();
  const l: Line = line = { text, todo: parts(text, patient), out: [], caption: blank(), at, wanted, began: performance.now(), ends: 0, pending: false };
  const ms = l.todo.reduce((all, { text: t, made }) => all + BREATH + (made && 'place' in made ? made.place[1] : guess(t)), -BREATH);
  run(l);
  return line === l ? ms : 0;
}

/** Puts every sentence that is ready behind the one before it. */
function run(l: Line) {
  if (line !== l || l.pending) return;
  while (l.todo.length) {
    const one = l.todo[0], { text, made } = one, now = performance.now();
    if (made instanceof Promise) {
      l.pending = true;
      const until = one.patient ? Math.max(l.ends, now) + SLOW : Math.max(l.ends, l.began) + PIECE;
      const late = new Promise<null>((done) => setTimeout(done, Math.max(0, until - now), null));
      void Promise.race([made, late]).then((m) => { l.pending = false; one.made = m; if (!m && line === l) studioStops(text); quietly(() => run(l)); });
      break;
    }
    l.todo.shift();
    // No sound for this one: only its words, and the next sentence does not wait for it.
    if (!made) { write(l.caption, text, Math.max(l.ends, now), Math.max(l.ends, now)); continue; }
    if (!l.out.length && !one.patient && now - l.wanted > OLD) { line = null; return voiceOff(); }
    const o = player.utter(made.buffer, made.place, l.out.length ? l.ends + BREATH : l.at);
    // The browser has not allowed sound yet.
    if (!o) return void (line = null);
    l.out.push(o);
    l.ends = o.to;
    write(l.caption, text, o.from, o.to);
  }
  if (l.todo.length) return l.out.length ? voiceOn(null) : undefined;
  const now = performance.now();
  if (!l.out.length) {
    // Nothing of it can be heard. The words stay as long as saying them would take, and a jump still gets an answer.
    const buffer = /^\d+\. /.test(l.text) && has('got it') ? player.recording() : undefined, o = buffer && player.utter(buffer, placeOf('got it'));
    if (o) l.out.push(o);
    l.ends = now + guess(l.text);
    write(l.caption = blank(), l.text, now, l.ends);
  }
  const left = (l.out[l.out.length - 1]?.to ?? 0) - now;
  if (left > 0) voiceOn(left); else voiceOff();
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

/** How loud the coach speaks right now, 0 to 1, for the avatar's visor. */
export function level(): number {
  return quietly(() => player.level()) ?? 0;
}

/** The words being said and when each one is heard, or null while the coach is quiet. */
export function caption(now = performance.now()): Caption | null {
  return line?.caption.text && now < line.ends + 400 ? line.caption : null;
}
