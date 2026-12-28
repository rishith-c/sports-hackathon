import { type AskState, askSheets, type AstraNote, ofJump, ofRep, type RepVerdict, type Try } from './coach';
import type { SessionState } from './app';
import { type Exercise, type GameSpec, isJump, type JumpClip, type Rep } from './contract';
import { type Earned, judge, type Stars } from './learn';
import { MOVES } from './moves';
import { type CutSheets, SheetKeeper } from './sheets';
import type { Named } from './sheets-worker';
import { closer, plan } from './shots';
import { missedJump, type Stand, standOf } from './tries';
import type { PoseFrame } from './types';

/**
 * Astra looks at every try by itself, also at one that our own tracking missed. The player has to say yes once. Until then and after a no
 * the pictures of the last try stay in this page, and go out only when the player asks for that one try. A made-up player is never sent.
 */
export interface AutoState {
  /** The quick first-rep review has no verdict on the whole set. */
  readonly firstRepN?: number;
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
interface Ask { cut: Promise<CutSheets | null>; one: Try; clip: JumpClip | null; firstRep?: boolean }

/** Where the answer is kept: to the question about jumps, and to the one about every try. A yes to the first is none to the second. */
const JUMPS = 'somatic.astra', TRIES = 'somatic.astra.every';
/** Astra looks at pictures up to 0.6 s after the landing. */
const BEFORE = 400, AFTER = 640;
/** A jump that nobody counted, from the dip to standing again, and how much of the picture has to change on average for it. */
const SPAN = 2400, MOVED = 0.012;
/** A jump is counted at the latest this long after the landing. */
const COUNTED_MS = 1200;
const MAX_GUESSES = 8, KEEP_MS = 8000;
const NOTHING: Look = { k: 'idle', fix: null, note: null, text: null, clip: null, uncounted: false };

/** Counted by us: a jump, or a whole set. Everything else only may have been one. */
const real = (a: Ask) => !!a.clip || !!a.one.reps || !!a.firstRep;
/** Push-ups, squats and punches are judged as a set, two pictures of each one. The other movements that a goal can ask for are not. */
function isSet({ lesson, move }: Pick<Extract<SessionState, { game: unknown }>, 'lesson' | 'move'>): boolean {
  const { exercise } = lesson.spec;
  return exercise === 'punch' || ((exercise === 'pushup' || exercise === 'squat') && (!move || move.name === MOVES[exercise].name));
}
/** The two pictures of one repetition. It is over a little before the arms or legs are all the way straight, and a hand is fastest a little before it is furthest out. */
const twoOf = (r: Rep, e: Exercise): [Named, Named] => (e === 'punch' ? [{ t: r.start - 60, name: 'before' }, { t: r.bottom + 80, name: 'reach' }] : [{ t: r.bottom, name: 'low' }, { t: r.end + 100, name: 'top' }]);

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
  /** A quick look at the first push-up while the rest of the set is still in progress. */
  firstRep = false;
  private firstAnswer: Look | null = null;
  /** Another page needs the pictures too. */
  want = false;
  private all = false;
  private running: Ask | null = null;
  /** One jump that counted, or up to two that only may have been jumps. */
  private next: Ask[] = [];
  /** How many of those went to Astra in this set. Walking around must not ask all the time. */
  private guesses = 0;
  private cancel: (() => void) | null = null;
  /** A game of a real player is on, with something that Astra looks at. */
  private active = false;
  /** The repetitions of the set that is on, and how many of the game were in the sets before or are in it. */
  private reps: Rep[] = [];
  private had = 0;
  private judged: readonly RepVerdict[] = [];
  /** The last jump of a set ends the game, and its landing still has to be kept. */
  private until = 0;
  /** Movement before this has been looked at. */
  private from = 0;
  private jumps = 0;
  /** The game has seen the whole player ready once in this set. Nothing goes to Astra by itself before that. */
  private ready = false;
  private playing = false;
  private bodies: Stand[] = [];
  /** Astra could not judge the last one that only may have been a jump. It is said when nothing better came. */
  private unsure: Look | null = null;
  /** The last try, for once(). */
  private held: Ask | null = null;
  /** The last two pieces of advice in this lesson, so that Astra can say if they worked. A try gets the ones that were there when it was made: nobody can follow advice that comes later. */
  private before: { fix: string; cue: string }[] = [];
  private lesson: string | null = null;
  private job: Omit<Try, 'times' | 'numbers'> | null = null;

  constructor(private readonly draw: () => void, private readonly send: typeof askSheets = askSheets, readonly keeper: Pick<SheetKeeper, 'saw' | 'body' | 'cut' | 'stop' | 'moved' | 'hold' | 'forget' | 'cutSet'> = new SheetKeeper()) {
    this.state = { ...this.answer(), ...NOTHING };
  }

  /** The page sets this once its question, its line and its off switch speak of every try, and not only of jumps. Until then no set is looked at, and what the player answered before does not count for it. */
  get sets() { return this.all; }
  set sets(on: boolean) { this.all = on; this.state = { ...this.state, ...this.answer() }; }
  private get key() { return this.all ? TRIES : JUMPS; }
  private answer(): Pick<AutoState, 'on' | 'asked'> {
    let kept: string | null = null;
    try { kept = sessionStorage.getItem(this.key); } catch { /* A browser that keeps nothing asks after every reload. */ }
    return { on: kept === 'yes' ? true : kept === 'no' ? false : null, asked: kept === 'yes' || kept === 'no' };
  }

  /** What the player answered. It can be changed at any time. Off drops what waits and stops what is on its way. */
  set(on: boolean) {
    try { sessionStorage.setItem(this.key, on ? 'yes' : 'no'); } catch { /* Then it is only for now. */ }
    if (!on) { this.stop(); this.firstAnswer = null; this.before = []; if (this.held) this.held = { ...this.held, one: { ...this.held.one, before: [] } }; }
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

  /** Astra looks at what is done in this lesson. The page shows the line, the question and the off switch wherever this is true. */
  watches(s: SessionState): boolean { return 'lesson' in s && !!s.lesson && (isJump(s.lesson.spec.exercise) || (this.sets && isSet(s))); }
  /** For the result page: what Astra saw in each repetition of this game that she could judge, over all sets. Another list each time an answer comes, and empty before. */
  get verdicts(): readonly RepVerdict[] { return this.judged; }
  /** Astra's verdict for one repetition, by Rep.n. Undefined before she has answered. Where real or clean is null our own judgement stays. */
  verdict(n: number): RepVerdict | undefined { return this.judged.find((r) => r.n === n); }
  /** The repetitions without the ones that Astra saw were none, and the line that says so. All of them, and no line, before she has answered. */
  counted(reps: readonly Rep[], exercise: Exercise): { reps: Rep[]; line: string | null } {
    const left = reps.filter((r) => this.verdict(r.n)?.real !== false), out = reps.length - left.length;
    const [one, many] = exercise === 'squat' ? ['squat', 'squats'] : exercise === 'punch' ? ['punch', 'punches'] : ['push-up', 'push-ups'];
    return { reps: left, line: out ? `I took out ${out} that ${out === 1 ? `was no ${one}` : `were no ${many}`}.` : null };
  }
  /** What the game won, for the result page. What was none wins no stars. It is never more than what was saved, and the same as before when nothing was taken out. */
  won<E extends Earned | undefined>(spec: GameSpec, reps: readonly Rep[], earned: E): E {
    const { reps: left, line } = this.counted(reps, spec.exercise);
    if (!earned || !line) return earned;
    const { quality, stars } = judge(spec, left);
    return { ...earned, quality, stars: Math.min(earned.stars, stars) as Stars, measured: earned.measured && left.length > 0 };
  }

  private get open() { return this.active || this.want || performance.now() < this.until; }
  /** Every camera picture. About 30 a second are enough for the sheets, and each one is made into a JPEG. */
  saw(video: HTMLVideoElement, t: number) { if (this.open && Math.abs(t - this.sawAt) >= 22) { this.sawAt = t; this.keeper.saw(video, t); } }
  private sawAt = -Infinity;
  /** Every tracked body. */
  body(f: PoseFrame) {
    if (!this.open) return;
    this.keeper.body(f);
    const b = this.active && standOf(f, this.playing);
    if (b) this.bodies.push(b);
    while (this.bodies[0]?.t < f.t - KEEP_MS) this.bodies.shift();
  }

  /** A jump that counted. */
  jump(clip: JumpClip, goal: string, teaches?: string) {
    this.jumps++;
    this.from = clip.land + COUNTED_MS;
    this.held = null;
    if (clip.madeUp) return;
    this.held = { cut: this.keeper.cut(clip.rep.start - BEFORE, clip.land + AFTER, shotsOf(clip)), one: { ...ofJump(clip, goal, teaches), before: this.before }, clip };
    if (this.state.on) this.ask(this.held);
  }

  /** With every change of the game, and at least a few times a second. It sees by itself when a set begins and ends. */
  phase(s: SessionState, madeUp: boolean) {
    const now = performance.now(), set = this.sets && 'game' in s && isSet(s), on = 'game' in s && s.phase !== 'result' && (set || isJump(s.lesson.spec.exercise)) && !madeUp && !s.madeUp;
    if (on && !this.active) {
      this.active = true;
      this.jumps = 0;
      this.ready = false;
      this.unsure = null;
      this.bodies = [];
      this.held = null;
      this.guesses = 0;
      this.reps = [];
      this.firstAnswer = null;
      this.had = 0;
      this.judged = [];
      this.keeper.forget();
      this.stop();
      this.become(NOTHING);
    }
    if ('game' in s && on) {
      if (s.lesson.id !== this.lesson) { this.lesson = s.lesson.id; this.before = []; }
      this.job = { exercise: s.lesson.spec.exercise, goal: s.lesson.spec.goal, teaches: 'teaches' in s.lesson ? String(s.lesson.teaches) : undefined };
      this.playing = s.phase === 'playing';
      // Whatever he did before was the way from the laptop to his place.
      if (this.playing && !this.ready) { this.ready = true; this.from = now; }
      if (set) this.count(s.reps, s.phase === 'rest');
      else if (this.ready && s.phase !== 'rest') this.look(now);
    } else if (this.active) {
      this.active = this.playing = false;
      this.until = madeUp ? 0 : now + 1500;
      if (s.phase !== 'result' || madeUp || s.madeUp) { this.held = null; this.stop(); return this.become(NOTHING); }
      if (set) return this.count(s.reps, true);
      // Nothing was measured: what Astra said about the last movement is all there is, or it is asked now.
      if (!this.jumps && this.state.k === 'idle') this.last(now);
    } else if (this.running && !('game' in s)) {
      // The player has left the result, so nobody waits for this answer any more.
      this.stop();
      this.become(NOTHING);
    }
  }

  /** Push-ups, squats and punches. Each one leaves two pictures when it counts, and at the end of the set Astra gets all of them. */
  private count(reps: readonly Rep[], over: boolean) {
    // One that only an AirPod felt has nothing to look at.
    for (const r of reps.slice(this.had)) if (this.job && r.seenBy !== 'airpods') {
      this.reps.push(r);
      this.keeper.hold(r.n, ...twoOf(r, this.job.exercise));
      if (this.firstRep && this.state.on && this.playing && !over && r === reps[0] && this.job.exercise === 'pushup') {
        // One sheet, anchored on the measured low point. Leave the two
        // pictures for the end-of-set verdict in the keeper.
        const from = r.start - 100, to = r.end + 100;
        const shots = [from, r.start, (r.start + r.bottom) / 2, r.bottom, (r.bottom + r.end) / 2, r.end, to].map((t) => ({ t, what: '' }));
        this.ask({ firstRep: true, clip: null, one: ofRep('pushup', r, this.job.goal, this.job.teaches), cut: this.keeper.cut(from, to, shots) });
      }
    }
    this.had = reps.length;
    // Emptying the pending list deduplicates redraws, while a final rep
    // arriving with the result still gets its two pictures.
    if (!over || !this.reps.length || !this.job) return;
    this.held = { cut: this.keeper.cutSet(), one: { ...this.job, times: {}, numbers: {}, reps: this.reps }, clip: null };
    this.reps = [];
    if (this.state.on) this.ask(this.held);
  }

  /** A jump has passed and nobody counted it, so Astra gets it. A walk is none. */
  private look(now: number) {
    const seen = missedJump(this.bodies, this.keeper.moved, this.from, now);
    if (!seen || now < seen.done) return;
    this.from = seen.done;
    const one = this.blind(seen);
    // A jump that counted is what the player wants to hear about, when he asks.
    if (!this.held?.clip) this.held = one;
    if (one && this.state.on && this.guesses < MAX_GUESSES) this.ask(one);
  }

  /** The set is over, and Astra has said nothing yet. */
  private last(now: number) {
    if (this.running) return this.become({ ...NOTHING, k: 'looking', uncounted: true });
    const seen = this.ready ? missedJump(this.bodies, this.keeper.moved, this.from, now) : null, one = seen && this.blind(seen);
    if (one) this.held = one;
    if (one && this.state.on) {
      this.become({ ...NOTHING, k: 'looking', uncounted: true });
      return this.ask(one);
    }
    if (this.unsure && this.state.on) return this.become(this.unsure);
    // Only for a player who asks for it: the liveliest moment, whatever it was.
    const any = this.held ? null : busiest(this.keeper.moved, now - 7000, now);
    this.held ??= any && this.blind(any);
  }

  private blind(seen: { from: number; to: number }): Ask | null {
    return this.job && { cut: this.keeper.cut(seen.from, seen.to), one: { ...this.job, times: {}, numbers: {}, before: this.before }, clip: null };
  }

  /** One at a time. A jump that counted takes the place of an older one and of any that only may have been a jump. A set waits for the set before it, because each has its own verdicts. */
  private ask(one: Ask) {
    if (!real(one)) this.guesses++;
    if (real(one) && this.running && !this.running.one.reps && !this.running.firstRep) this.stop();
    if (!this.running) return void this.run(one);
    if (one.one.reps) this.next.push(one);
    else if (real(one)) this.next = [one];
    // Whoever has jumped walks to the laptop next, so the newest movement is not always the jump.
    else if (!this.next.some(real)) this.next = [...this.next, one].slice(-2);
  }

  private async run(ask: Ask) {
    this.running = ask;
    if (real(ask) || (!this.active && this.state.k !== 'note')) this.become({ ...NOTHING, k: 'looking', clip: ask.clip, uncounted: !real(ask) });
    const cut = await ask.cut.catch(() => null);
    if (this.running !== ask) return;
    if (!cut || (ask.one.reps && (!cut.reps?.length || cut.reps.some((n) => !ask.one.reps!.some((r) => r.n === n))))) {
      return this.over(ask, { k: 'no', why: 'no-film', text: 'There are no pictures of this one.', again: false });
    }
    this.cancel = this.send(cut, ask.one, (s) => {
      if (this.running !== ask) return;
      if (s.k === 'watching' && s.fix) this.become({ ...NOTHING, k: 'fix', fix: s.fix, clip: ask.clip, uncounted: !real(ask) });
      if (s.k === 'answered' && s.note.reps) {
        const reps = s.note.reps.filter((r) => cut.reps?.includes(r.n));
        this.over(ask, { ...s, note: { ...s.note, reps } });
      } else if (s.k === 'answered' || s.k === 'no') this.over(ask, s);
    });
  }

  private over(ask: Ask, s: Extract<AskState, { k: 'answered' | 'no' }>) {
    this.running = null;
    this.cancel = null;
    const note = s.k === 'answered' ? s.note : null, about = { ...NOTHING, clip: ask.clip, uncounted: !real(ask), ...(ask.firstRep && { firstRepN: 1 }) };
    if (note?.reps) this.judged = [...this.judged, ...note.reps];
    if (note?.clear && this.state.on) this.before = [...this.before, { fix: note.fix, cue: note.cue }].slice(-2);
    // After the set the first one that Astra could judge is the answer, and the movements around it do not matter.
    const next = !real(ask) && note?.clear && !this.active ? [] : this.next;
    // In the middle of a set "that was no jump" only means that the player walked around, and it never takes the place of a real note.
    if (ask.firstRep && note?.clear) this.firstAnswer = { ...about, k: 'note', fix: note.fix, note };
    if (ask.one.reps && !note && this.firstAnswer && ask.one.reps[0]?.n === 1) this.become(this.firstAnswer);
    else if (real(ask) || note?.clear || (!this.active && !next.length && this.state.k !== 'note')) this.become(note ? { ...about, k: 'note', fix: note.clear ? note.fix : null, note } : { ...about, k: 'no', text: s.k === 'no' ? s.text : null });
    else if (note) this.unsure = { ...about, k: 'note', note };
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
