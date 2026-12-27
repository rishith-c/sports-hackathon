import { type Line, RANK } from './lane';
import { cueKey, has, lane, player, quietly, SAVED, sound } from './out';
import type { Player } from './player';
import { hush, speak, until } from './speak';
import { voice } from './studio';

/**
 * What the player hears, from 3 to 4 metres away: recorded hits and a coach who says one short line at a time.
 *
 * No call throws or waits, so all of them are safe in the frame loop. `when` is a time on the performance.now() clock, in
 * milliseconds. Give it early and the sound lands with the picture. Left out, the sound plays now.
 */

let prepared = false;
let counting: ((finished: boolean) => void) | null = null;
let lastCantSee = -Infinity;
let lastXp = -Infinity;
let secondTake = false;
/** Lines waiting for a moment in the replay. */
const planned = new Set<ReturnType<typeof setTimeout>>();

const hit = (name: Parameters<Player['hit']>[0], when?: number) => {
  if (sound.on) quietly(() => player.hit(name, when));
};
const say = (line: Line, when?: number) => {
  if (!sound.on || sound.live || sound.listening) return;
  // VoiceStudio can say what nobody made ahead: a number, or a cue filed by its own sentence.
  if (!has(line.clip)) return void (voice.studio && speak(line.clip.replace(/^n(?=\d+$)/, '')));
  const now = performance.now(), wait = Math.max(when === undefined ? 0 : when - now, until() - now);
  if (when === undefined && wait > line.patience) return;
  if (wait <= 0) return void quietly(() => lane.say(line));
  const t = setTimeout(() => {
    planned.delete(t);
    // Looks again: someone else may have started to speak.
    say(line);
  }, wait);
  planned.add(t);
};
const moment = (clip: string, then?: Line): Line => ({ clip, rank: RANK.moment, patience: 5000, lead: 280, then });

export const feel = {
  /** Loads the recordings and opens the sound at the first click or key. Call it once when the page loads. */
  prepare() {
    if (prepared) return quietly(() => player.open());
    prepared = true;
    void player.load().catch((e) => console.warn('Somatic runs without sound:', e));
    // Kept for the whole visit: the browser can put the sound to sleep again.
    quietly(() => {
      for (const type of ['pointerdown', 'pointerup', 'keydown'] as const) addEventListener(type, () => quietly(() => player.open()), { capture: true, passive: true });
    });
  },
  get on() {
    return sound.on;
  },
  /** The one switch. It is remembered. */
  setOn(next: boolean) {
    if (!next) quietly(silence);
    sound.on = next;
    quietly(() => localStorage.setItem(SAVED, next ? 'on' : 'off'));
  },
  /** True while the live coach (speak.ts) talks. The sounds stay, the words are his, so nothing is said twice. */
  setLive(next: boolean) {
    sound.live = next;
    if (next) quietly(() => lane.stop());
  },
  /** Silence at once: what is sounding, what is planned, and a countdown. */
  stop() {
    counting?.(false);
    quietly(silence);
  },

  // The game
  ready() {
    hit('rep');
    say(moment('got-it'));
  },
  /** 3 at once, then 2, 1, 0 a second apart, even with no sound. Gives true at go, false if it was stopped. */
  countdown(onTick?: (n: 3 | 2 | 1 | 0) => void): Promise<boolean> {
    counting?.(false);
    return new Promise((done) => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const end = (finished: boolean) => {
        timers.forEach(clearTimeout);
        if (counting === end) counting = null;
        done(finished);
      };
      counting = end;
      const tick = (n: 3 | 2 | 1 | 0) => {
        hit(n ? 'count' : 'number');
        if (sound.on) quietly(hush);
        if (sound.on) quietly(() => lane.cutIn(moment(n ? `n${n}` : 'go')));
        quietly(() => onTick?.(n));
        if (!n) end(true);
      };
      ([2, 1, 0] as const).forEach((n, i) => timers.push(setTimeout(() => tick(n), (i + 1) * 1000)));
      tick(3);
    });
  },
  /** A finished rep or jump. A good one is counted out loud, a missed one gets its cue. */
  rep(n: number, good: boolean, cue?: string | null) {
    hit(good ? 'rep' : 'wrong');
    if (good) say({ clip: `n${n}`, rank: RANK.number, patience: 700 });
    else if (cue) feel.cue(cue);
  },
  lastOne() {
    say({ clip: 'last-one', rank: RANK.note, patience: 900 });
  },
  /** The one thing to change. Gives false when that sentence was never recorded. */
  cue(text: string): boolean {
    const clip = cueKey(text);
    if (!has(clip) && !voice.studio) return false;
    say({ clip, rank: RANK.cue, patience: 2500 });
    return true;
  },
  setDone(rest: boolean) {
    hit('number');
    say(moment('nice-set', rest ? moment('rest') : undefined));
  },
  restOver() {
    hit('unlock');
    say({ ...moment('ready'), lead: 560 });
  },
  /** At most once every eight seconds, so it can be called on every frame. */
  cantSeeYou(feetOnly = false) {
    if (performance.now() - lastCantSee < 8000) return;
    lastCantSee = performance.now();
    say({ clip: feetOnly ? 'cant-see-feet' : 'cant-see', rank: RANK.cue, patience: 2500 });
  },
  lessonDone(when?: number) {
    hit('lesson-done', when);
  },

  // The replay
  moment(at: 'dip' | 'takeoff' | 'top' | 'land' | 'end', when?: number) {
    if (at === 'takeoff') hit('takeoff', when);
    else if (at === 'land') hit('land', when);
    else if (at === 'end') hit('number', when);
    // dip and top: nothing on purpose. The quiet before the landing is the moment.
  },
  /** The number lands, then the coach says it, 1 to 299. Pass the same rounded number the screen shows. */
  measured(cm: number, best = false, when?: number) {
    hit('number', when);
    const clip = `n${Math.round(cm)}`, praise = best ? moment('best') : undefined;
    if (has(clip) || voice.studio) say(moment(clip, praise), when);
    else if (praise) say(praise, when);
  },

  // The fight
  /** A fist lands: heard at once, also three times a second and while the coach speaks. */
  punch(kind: 'light' | 'solid' | 'big' | 'block' | 'special', when?: number) {
    // Two takes of the common ones take turns, so a quick one-two does not sound like a machine.
    secondTake = !secondTake;
    hit(secondTake && (kind === 'light' || kind === 'solid') ? `punch-${kind}-2` : `punch-${kind}`, when);
  },

  // The screens
  tap() {
    hit('tap');
  },
  right() {
    hit('right');
  },
  /** Low and soft. Never a buzzer. */
  wrong() {
    hit('wrong');
  },
  star(n: 1 | 2 | 3, when?: number) {
    hit(`star-${n}`, when);
  },
  /** Once per step while XP counts up. Steps closer together than 70 ms are left out. */
  xp() {
    if (performance.now() - lastXp < 70) return;
    lastXp = performance.now();
    hit('xp');
  },
  streak() {
    hit('streak');
  },
  unlock() {
    hit('unlock');
  },
};

function silence() {
  planned.forEach(clearTimeout);
  planned.clear();
  lane.stop();
  hush();
  player.clear();
}

export type Feel = typeof feel;
