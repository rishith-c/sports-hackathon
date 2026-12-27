import { type AskState, askSheets, type AstraNote, ofJump, type Try } from './coach';
import type { SessionState } from './app';
import { isJump, type JumpClip } from './contract';
import { type CutSheets, SheetKeeper } from './sheets';
import { closer, plan } from './shots';
import type { PoseFrame } from './types';

/**
 * Astra looks at every try by itself, also at one that our own tracking missed. The player has to say yes once. Until then and after a no
 * the pictures of the last try stay in this page, and go out only when the player asks for that one try. A made-up player is never sent.
 */
export interface AutoState {
  /** null until the player has answered in this tab. Only true sends anything by itself. */
  readonly on: boolean | null;
  /** The player has answered, yes or no. */
  readonly asked: boolean;
  /** looking: Astra has the pictures. fix: the first line is here, the rest comes. no: `text` says why there is no note. */
  readonly k: 'idle' | 'looking' | 'fix' | 'note' | 'no';
  readonly fix: string | null;
  readonly note: AstraNote | null;
  readonly text: string | null;
  /** The jump it is about. null for one that was not counted. */
  readonly clip: JumpClip | null;
  /** Our own tracking missed this one. Astra saw it, and nothing was measured. */
  readonly uncounted: boolean;
}
type Look = Omit<AutoState, 'on' | 'asked'>;
interface Ask { cut: Promise<CutSheets | null>; one: Try; clip: JumpClip | null }

const KEY = 'somatic.astra';
/** Astra looks at pictures up to 0.6 s after the landing. */
const BEFORE = 400, AFTER = 640;
/** A jump that nobody counted, from the dip to standing again, and how much of the picture has to change on average for it. */
const SPAN = 2400, MOVED = 0.012;
/** The most movement has passed when it is this much calmer again. */
const CALMER = 0.8;
/** A jump is counted at the latest this long after the landing. */
const COUNTED_MS = 1200;
const MAX_GUESSES = 8;
const NOTHING: Look = { k: 'idle', fix: null, note: null, text: null, clip: null, uncounted: false };

/** The moments of a jump that was counted, on the page clock. */
export function shotsOf(clip: JumpClip) {
  const from = Math.min(clip.rep.start, clip.rep.bottom - BEFORE, clip.takeoff - 700), at = (t: number) => t - from;
  return closer(plan({ bottom: at(clip.rep.bottom), takeoff: at(clip.takeoff), top: at(clip.top), land: at(clip.land) }, clip.land + AFTER - from)).shots.map((s) => ({ ...s, t: s.t + from }));
}

/** The part of the last seconds with the most movement, between `from` and `to`. Null when it was calm, or too short. */
export function busiest(moved: readonly { t: number; v: number }[], from: number, to: number): { from: number; to: number; v: number } | null {
  const all = moved.filter((m) => m.t >= from && m.t <= to);
  let best: { from: number; to: number; v: number } | null = null;
  for (let i = 0, j = 0, sum = 0; j < all.length; j++) {
    sum += all[j].v;
    while (all[j].t - all[i].t > SPAN) sum -= all[i++].v;
    const v = sum / (j - i + 1);
    if (all[j].t - all[i].t > SPAN * 0.9 && v >= MOVED && (!best || v > best.v)) best = { from: all[i].t, to: all[j].t, v };
  }
  if (!best) return null;
  // With the movement in the middle, so that the dip before it and the landing after it are there too.
  const { from: a, to: b, v } = best, mine = all.filter((m) => m.t >= a && m.t <= b), sum = mine.reduce((n, m) => n + m.v, 0);
  const start = Math.max(all[0].t, Math.min(mine.reduce((n, m) => n + m.t * m.v, 0) / sum - SPAN / 2, all.at(-1)!.t - SPAN));
  return { from: start, to: start + SPAN, v };
}

export class Auto {
  state: AutoState;
  /** Another page needs the pictures too. */
  want = false;
  private running: Ask | null = null;
  /** One jump that counted, or up to two that only may have been jumps. */
  private next: Ask[] = [];
  /** How many of those went to Astra in this set. Walking around must not ask all the time. */
  private guesses = 0;
  private cancel: (() => void) | null = null;
  /** A jump game of a real player is on. */
  private active = false;
  /** The last jump of a set ends the game, and its landing still has to be kept. */
  private until = 0;
  /** Movement before this has been looked at. */
  private from = 0;
  private counted = 0;
  /** The last try, for once(). */
  private held: Ask | null = null;
  /** The last two pieces of advice in this lesson, so that Astra can say if they worked. A try gets the ones that were there when it was made: nobody can follow advice that comes later. */
  private before: { fix: string; cue: string }[] = [];
  private lesson: string | null = null;
  private job: Omit<Try, 'times' | 'numbers'> | null = null;

  constructor(private readonly draw: () => void, private readonly send: typeof askSheets = askSheets, readonly keeper: Pick<SheetKeeper, 'saw' | 'body' | 'cut' | 'stop' | 'moved'> = new SheetKeeper()) {
    let kept: string | null = null;
    try { kept = sessionStorage.getItem(KEY); } catch { /* A browser that keeps nothing asks after every reload. */ }
    this.state = { on: kept === 'yes' ? true : kept === 'no' ? false : null, asked: kept === 'yes' || kept === 'no', ...NOTHING };
  }

  /** What the player answered. It can be changed at any time. Off drops what waits and stops what is on its way. */
  set(on: boolean) {
    try { sessionStorage.setItem(KEY, on ? 'yes' : 'no'); } catch { /* Then it is only for now. */ }
    if (!on) { this.stop(); this.before = []; if (this.held) this.held = { ...this.held, one: { ...this.held.one, before: [] } }; }
    this.state = { ...(on ? this.state : NOTHING), on, asked: true };
    this.draw();
  }

  /** The player asks for the last try alone, also when Astra does not watch by itself. False when there is none. */
  once(): boolean {
    if (!this.held || this.running) return false;
    void this.run(this.held);
    return true;
  }
  /** once() has something to send. */
  get can() { return !!this.held && !this.running; }

  private get open() { return this.active || this.want || performance.now() < this.until; }
  /** Every camera picture. */
  saw(video: HTMLVideoElement, t: number) { if (this.open) this.keeper.saw(video, t); }
  /** Every tracked body. */
  body(f: PoseFrame) { if (this.open) this.keeper.body(f); }

  /** A jump that counted. */
  jump(clip: JumpClip, goal: string, teaches?: string) {
    this.counted++;
    this.from = clip.land + COUNTED_MS;
    this.held = null;
    if (clip.madeUp) return;
    this.held = { cut: this.keeper.cut(clip.rep.start - BEFORE, clip.land + AFTER, shotsOf(clip)), one: { ...ofJump(clip, goal, teaches), before: this.before }, clip };
    if (this.state.on) this.ask(this.held);
  }

  /** With every change of the game, and at least a few times a second. It sees by itself when a set begins and ends. */
  phase(s: SessionState, madeUp: boolean) {
    const now = performance.now(), on = 'game' in s && s.phase !== 'result' && isJump(s.lesson.spec.exercise) && !madeUp && !s.madeUp;
    if (on && !this.active) {
      this.active = true;
      this.from = now;
      this.counted = 0;
      this.held = null;
      this.guesses = 0;
      this.stop();
      this.become(NOTHING);
    }
    if ('game' in s && on) {
      if (s.lesson.id !== this.lesson) { this.lesson = s.lesson.id; this.before = []; }
      this.job = { exercise: s.lesson.spec.exercise, goal: s.lesson.spec.goal, teaches: 'teaches' in s.lesson ? String(s.lesson.teaches) : undefined };
      if (s.phase !== 'rest') this.look(now);
    } else if (this.active) {
      this.active = false;
      this.until = madeUp ? 0 : now + 1500;
      if (s.phase !== 'result' || madeUp || s.madeUp) { this.held = null; this.stop(); return this.become(NOTHING); }
      // Nothing was measured: what Astra said about the last movement is all there is, or it is asked now.
      if (!this.counted && this.state.k === 'idle') this.last(now);
    }
  }

  /** While nobody counts: the most movement has just passed, so Astra gets it. */
  private look(now: number) {
    const { moved } = this.keeper, seen = busiest(moved, this.from, now);
    if (!seen || !moved.length) return;
    const late = moved.filter((m) => m.t > now - 700), calm = late.reduce((sum, m) => sum + m.v, 0) / Math.max(1, late.length);
    // A jump that counts comes a moment after the landing, and then this movement was that jump.
    if (now - seen.to < COUNTED_MS - 700 || calm > seen.v * CALMER) return;
    this.from = seen.to - SPAN / 3;
    const one = this.blind(seen);
    // A jump that counted is what the player wants to hear about, when he asks.
    if (!this.held?.clip) this.held = one;
    if (one && this.state.on && this.guesses < MAX_GUESSES) this.ask(one);
  }

  /** The set is over, and Astra has said nothing yet. */
  private last(now: number) {
    if (this.running) return this.become({ ...NOTHING, k: 'looking', uncounted: true });
    const seen = busiest(this.keeper.moved, now - 7000, now);
    this.held ??= seen && this.blind(seen);
    if (!this.held || !this.state.on) return;
    this.become({ ...NOTHING, k: 'looking', uncounted: true });
    this.ask(this.held);
  }

  private blind(seen: { from: number; to: number }): Ask | null {
    return this.job && { cut: this.keeper.cut(seen.from, seen.to), one: { ...this.job, times: {}, numbers: {}, before: this.before }, clip: null };
  }

  /** One at a time. Of the jumps that counted the newest waits, and one of them is worth more than any that may have been a jump. */
  private ask(one: Ask) {
    if (!one.clip) this.guesses++;
    if (one.clip && this.running && !this.running.clip) this.stop();
    if (!this.running) return void this.run(one);
    if (one.clip) this.next = [one];
    // Whoever has jumped walks to the laptop next, so the newest movement is not always the jump.
    else if (!this.running.clip) this.next = [...this.next, one].slice(-2);
  }

  private async run(ask: Ask) {
    this.running = ask;
    if (ask.clip || (!this.active && this.state.k !== 'note')) this.become({ ...NOTHING, k: 'looking', clip: ask.clip, uncounted: !ask.clip });
    const cut = await ask.cut.catch(() => null);
    if (this.running !== ask) return;
    if (!cut) return this.over(ask, { k: 'no', why: 'no-film', text: 'There are no pictures of this one.', again: false });
    this.cancel = this.send(cut, ask.one, (s) => {
      if (this.running !== ask) return;
      if (s.k === 'watching' && s.fix) this.become({ ...NOTHING, k: 'fix', fix: s.fix, clip: ask.clip, uncounted: !ask.clip });
      if (s.k === 'answered' || s.k === 'no') this.over(ask, s);
    });
  }

  private over(ask: Ask, s: Extract<AskState, { k: 'answered' | 'no' }>) {
    this.running = null;
    this.cancel = null;
    const note = s.k === 'answered' ? s.note : null, about = { ...NOTHING, clip: ask.clip, uncounted: !ask.clip };
    if (note?.clear && this.state.on) this.before = [...this.before, { fix: note.fix, cue: note.cue }].slice(-2);
    // After the set the first one that Astra could judge is the answer, and the movements around it do not matter.
    const next = !ask.clip && note?.clear && !this.active ? [] : this.next;
    // In the middle of a set "that was no jump" only means that the player walked around, and it never takes the place of a real note.
    if (ask.clip || note?.clear || (!this.active && !next.length && this.state.k !== 'note')) this.become(note ? { ...about, k: 'note', fix: note.clear ? note.fix : null, note } : { ...about, k: 'no', text: s.k === 'no' ? s.text : null });
    this.next = next.slice(1);
    if (next[0]) void this.run(next[0]);
  }

  private stop() {
    const { cancel } = this;
    this.running = this.cancel = null;
    this.next = [];
    cancel?.();
  }

  private become(look: Look) {
    if (look === NOTHING && this.state.k === 'idle') return;
    this.state = { on: this.state.on, asked: this.state.asked, ...look };
    this.draw();
  }
}
