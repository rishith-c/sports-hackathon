import { footCounts } from '../air/foot';
import { isHit, METRICS, type GameState, type HeadSample, type JumpClip, type Rep } from '../contract';
import { currentLesson, finishLesson, finishOwnGoal, type Lesson, LESSONS, levelOf, newProgress, passOver, statusOf, streakOn, type Progress } from '../learn';
import { HitCounter } from '../hits';
import { countsAttempts, findMove, frontOn, GET_DOWN, isPushup, MoveCounter, NO_PLAYER, onHands, PushupCounter, pushupMissing, type Move, type MoveId } from '../moves';
import type { PoseFrame } from '../types';
import { Game, type GameEngine } from './game';
import { readPath, type LessonPath } from './path';
import { fallback, jumpPlan, lessonPlan, movePlan, plannedGoal, type Plan } from './plans';
import { HeadReadings, issue, NO_BODY, type Framing } from './sensors';
import type { Active, Home, Result, SessionOptions, SessionState } from './types';

/** At the bottom of a push-up in front of the laptop the head and shoulders can be under the picture. That long is one slow repetition, not a player who left. */
const UNDER_MS = 2500;
/** On the way down to the hands the arms or the shoulders are out of the picture for a moment. Only when it lasts this long it is the screen. */
const DOWN_MS = 5000;
const READY_MS = 1000, LOST_MS = 600, AIR_MS = 1000, PLAN_MS = 15_000;
const SAVE_FAILED = 'Progress could not be saved. Your result is still here.';
/** A punch or a shot needs no legs, and with an AirPod in the hand not even a camera. */
const words = (lesson: Lesson, message: string, move?: Move | null) =>
  message === NO_BODY && isHit(lesson.spec.exercise) ? 'Show the camera your shoulders, or hit with an AirPod in your hand.' : message === NO_BODY && isPushup(move) ? NO_PLAYER : message;

const home = (progress: Progress, message: string | null = null, closest: MoveId | null = null): Home =>
  ({ phase: 'home', progress, message, closest, busy: false });

function active(s: SessionState): s is Active {
  return s.phase === 'getReady' || s.phase === 'playing' || s.phase === 'rest';
}

type Listener = (state: SessionState) => void;

/** One player's session. Frame, head, clip and tick timestamps must use the same clock. */
export class Session {
  private readonly listeners = new Set<Listener>();
  private selectedPath: LessonPath | null = null;
  private current: SessionState;
  private engine: GameEngine | null = null;
  private counter: MoveCounter | PushupCounter | HitCounter | null = null;
  private readings = new HeadReadings();
  private readySince: number | null = null;
  private cutOff: number | null = null;
  private lastFrame = -Infinity;
  private segmentStart = -Infinity;
  private lastAir = -Infinity;
  /** The whole lesson, while a sample of one try is played. */
  private whole: Lesson | null = null;
  private cancelPlan?: () => void;
  private saving?: Promise<void>;

  constructor(private readonly options: SessionOptions) {
    this.current = home(options.progress ?? newProgress());
  }

  get state() { return this.current; }
  get path() { return this.selectedPath; }
  private get lessons() { return this.path?.unit.lessons ?? this.options.lessons ?? LESSONS; }
  get currentLesson() { return currentLesson(this.current.progress, this.lessons); }

  /** Supply the complete /api/path reply, or null after an error. */
  setPath(input: unknown, goal = ''): LessonPath | null {
    if (this.current.phase !== 'home') return null;
    this.cancelPlan?.();
    const path = readPath(input, goal);
    this.selectedPath = path;
    this.publish(home(this.current.progress, path.saved ? 'Saved path' : null));
    return path;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.current);
    return () => { this.listeners.delete(listener); };
  }

  /** With the AirPod on the foot nobody has to be in the picture. */
  private words(lesson: Lesson, message: string, move?: Move | null) {
    return message === NO_BODY && !move && this.options.foot?.() && footCounts(lesson.spec) ? 'Stand still with the AirPod on your foot.' : words(lesson, message, move);
  }

  private publish(next: SessionState) {
    this.current = next;
    for (const cb of this.listeners) {
      if (this.current !== next) break;
      cb(next);
    }
  }

  choose(id: string) {
    if (this.current.phase !== 'home') return;
    this.cancelPlan?.();
    const lesson = this.lessons.find(l => l.id === id);
    if (!lesson || statusOf(this.current.progress, id, this.lessons) === 'locked') {
      this.publish(home(this.current.progress, lesson ? 'Finish the previous lesson first.' : 'Lesson not found.'));
      return;
    }
    this.select(lessonPlan(lesson, 'lesson', this.path?.saved));
  }

  private select(plan: Plan) {
    this.publish({ phase: 'lesson', progress: this.current.progress, message: plan.saved ? 'Saved game' : null, ...plan });
  }

  async goal(text: string): Promise<void> {
    if (this.current.phase !== 'home') return;
    this.cancelPlan?.();
    const goal = text.trim(), { progress } = this.current;
    if (!goal) return this.publish(home(progress, 'Enter a training goal.'));
    const found = findMove(goal);
    if (found?.as === 'no') return this.publish(home(progress, found.why, found.closest));
    const path = this.options.planPath;
    if (!path && found?.as === 'jump') return this.select(jumpPlan(found.exercise, goal));
    if (!path && found?.as === 'move') return this.select(movePlan(found.move, goal, true));
    const planner = path ?? this.options.planGame;
    if (!planner) return this.publish({ ...home(progress, 'AI planning is offline. Choose a movement to practise.'), showMoves: true });

    // Only the latest request can change the screen. Back also releases the timeout.
    const pending: Home = { ...home(progress), busy: true };
    let cancel!: () => void;
    const deadline = new Promise<null>(resolve => { cancel = () => resolve(null); });
    this.cancelPlan = cancel;
    const timeout = setTimeout(cancel, PLAN_MS);
    this.publish(pending);
    try {
      if (this.current !== pending) return;
      const answer = await Promise.race([planner(goal), deadline]);
      if (this.current !== pending) return;
      if (path) { this.setPath(answer, goal); return; }
      const plan = plannedGoal(goal, answer);
      if ('why' in plan) this.publish(home(progress, plan.why));
      else this.select(plan);
    } catch {
      if (this.current === pending) {
        if (path) this.setPath(null, goal);
        else this.select(fallback());
      }
    } finally {
      clearTimeout(timeout);
      if (this.cancelPlan === cancel) this.cancelPlan = undefined;
    }
  }

  start() {
    const s = this.current;
    if (s.phase !== 'lesson' && s.phase !== 'result') return;
    this.play(this.wholeOf(s), s);
  }

  /** One try by the made-up player: the same game, with one rep. */
  sample(): boolean {
    const s = this.current;
    if (s.phase === 'home') return false;
    this.whole = this.wholeOf(s);
    this.play({ ...this.whole, spec: { ...this.whole.spec, sets: 1, repsPerSet: 1 } }, s, true);
    return true;
  }

  private wholeOf(s: Exclude<SessionState, Home>) { return 'madeUp' in s && s.madeUp && this.whole ? this.whole : s.lesson; }

  /** Starts this lesson at once, from anywhere, also when it is not the player's next one. */
  begins(lesson: Lesson, source: Plan['source'] = 'lesson') {
    this.cancelPlan?.();
    this.play(lesson, { ...home(this.current.progress), phase: 'lesson', ...lessonPlan(lesson, source) });
  }

  /** On to the next lesson, always. One without a star is left behind, and the next one opens all the same. */
  next() {
    const s = this.current;
    if (s.phase === 'home') return;
    this.resetTracking();
    this.engine = null;
    const { lessons } = this, at = s.source === 'lesson' ? lessons.findIndex(l => l.id === s.lesson.id) : -1;
    const progress = at < 0 ? s.progress : passOver(s.progress, s.lesson.id), ahead = currentLesson(progress, lessons);
    const next = (at >= 0 && lessons.slice(at + 1).find(l => !l.optional && statusOf(progress, l.id, lessons) !== 'locked')) || (ahead?.id === s.lesson.id ? null : ahead);
    this.current = home(progress);
    if (next) this.choose(next.id); else this.publish(this.current);
    if (progress !== s.progress) this.persist(progress);
  }

  private play(lesson: Lesson, { move, source, saved, progress }: Exclude<SessionState, Home>, madeUp?: true) {
    this.engine = this.options.makeGame?.(lesson.spec) ?? new Game(lesson.spec);
    this.lastFrame = -Infinity;
    this.resetTracking();
    this.publish({
      phase: 'getReady', lesson, move, source, saved, progress, message: this.words(lesson, NO_BODY, move),
      game: { ...this.engine.state }, reps: [], lastJump: null, heldMs: 0, paused: false, ...(madeUp && { madeUp }),
    });
  }

  private resetTracking() {
    this.readySince = null;
    this.counter = null;
    this.readings = new HeadReadings();
  }

  private interrupt(s: Active, why: string, paused = false) {
    this.resetTracking();
    const message = this.words(s.lesson, why, s.move);
    const phase = s.phase === 'rest' ? 'rest' : 'getReady';
    if (s.phase !== phase || s.message !== message || s.paused !== paused) {
      const game = phase === 'rest' ? s.game : { ...s.game, phase: 'ready' as const };
      this.publish({ ...s, phase, game, message, paused, heldMs: 0 });
    }
  }

  cameraLost() {
    const s = this.current;
    // The page says this over and over while there is no camera. A game on the AirPod in the hand must still get to begin.
    if (active(s) && !s.paused && !this.heard(s, this.lastAir)) this.interrupt(s, 'Camera disconnected. Reconnect to continue.');
  }

  pause() {
    const s = this.current;
    if (active(s) && !s.paused) this.interrupt(s, 'Paused.', true);
  }

  resume() {
    const s = this.current;
    if (active(s) && s.paused) this.interrupt(s, s.phase === 'rest' ? 'Rest between sets.' : NO_BODY);
  }

  frame(frame: PoseFrame | null, framing: Framing = {}) {
    let s = this.current;
    if (!active(s) || s.paused || s.phase === 'rest') return;
    if (frame && (!Number.isFinite(frame.t) || frame.t <= this.lastFrame)) return;
    const gap = frame ? frame.t - this.lastFrame : Infinity;
    if (frame) this.lastFrame = frame.t;
    const reason = this.wrong(s, frame, s.phase === 'getReady', framing);
    if ((!frame || reason) && s.phase === 'playing' && this.heard(s, frame?.t ?? this.lastAir)) return;
    // Nobody has to hold still before push-ups: bent arms keep the counter, and the first repetition it sees begins the set.
    const bent = reason === GET_DOWN && s.phase === 'getReady' && isPushup(s.move);
    if (!frame || (reason && !bent)) return this.interrupt(s, reason ?? NO_BODY);
    if (gap > this.patience && !(s.phase === 'playing' && this.heard(s, frame.t))) {
      this.resetTracking();
      if (s.phase === 'playing') {
        this.interrupt(s, NO_BODY);
        s = this.current;
        if (s.phase !== 'getReady' || s.paused) return;
        const wrong = this.wrong(s, frame, true, framing);
        if (wrong) return this.interrupt(s, wrong);
      }
    }
    if (s.phase === 'getReady') {
      // It also sees the second before the start. There it learns where this player's top is.
      const early = isPushup(s.move) ? (this.counter ??= new PushupCounter(s.move)).push(frame) : null;
      if (early) {
        this.begin(s, frame.t);
        const now = this.current;
        if (now.phase === 'playing') this.accept(now, early, null);
        return;
      }
      if (bent && !(this.counter as PushupCounter).ready) {
        this.readySince = null;
        if (s.message !== GET_DOWN) this.publish({ ...s, message: GET_DOWN });
        return;
      }
      this.readySince ??= frame.t;
      if (frame.t - this.readySince < READY_MS) {
        const message = 'Hold this position for one second.';
        if (s.message !== message) this.publish({ ...s, message });
        return;
      }
      this.begin(s, frame.t);
      this.counter?.push(frame);
      return;
    }
    if (!this.counter) return;
    const rep = this.counter.push(frame), now = this.current;
    // A call can have changed what is on screen.
    if (now.phase === 'playing') s = now;
    if (rep) {
      const ears = (s.lesson.spec.airpods ?? 'ears') === 'ears';
      this.accept(s, ears ? this.readings.addTo(rep) : rep, null);
    } else if (s.heldMs !== this.counter.held) {
      this.publish({ ...s, heldMs: this.counter.held });
    }
  }

  /** Hits are counted from the arms, so they need no legs and no stance: a player can sit at a desk. */
  private wrong(s: Active, frame: PoseFrame | null, ready: boolean, framing: Framing) {
    // Push-ups also work right in front of the laptop, where nobody sees hips and feet. A set under way goes on as long as there is a body.
    if (isPushup(s.move) && frame?.picture && frame.joints.length >= 99) {
      const front = frontOn(frame), missing = ready ? pushupMissing(frame) : null;
      if (!missing || missing === NO_PLAYER) this.cutOff = null;
      else if (frame.t - (this.cutOff ??= frame.t) < DOWN_MS) return GET_DOWN;
      if (missing) return missing;
      if (front) return ready && !onHands(frame) ? GET_DOWN : null;
    }
    return isHit(s.lesson.spec.exercise) && frame && frame.joints.length >= 99 && !framing.tooClose ? null : issue(frame, s.move, ready, framing);
  }

  private get patience() { return this.counter instanceof PushupCounter && this.counter.under ? UNDER_MS : LOST_MS; }

  private begin(s: Active, t: number) {
    // The counter of push-ups is as old as this set, and has seen a first one that went down before the start.
    this.segmentStart = isPushup(s.move) ? -Infinity : t;
    const { exercise, rules, calls } = s.lesson.spec;
    this.counter = isPushup(s.move) ? this.counter ?? new PushupCounter(s.move) : s.move ? new MoveCounter(s.move, countsAttempts(s.move)) : isHit(exercise) ? new HitCounter(exercise, {
      calls, guard: rules.some(r => r.metric === 'guardMs'), onHit: this.options.onHit,
      onCall: call => {
        const now = this.current;
        if (now.phase === 'playing') this.publish({ ...now, message: call.words });
        this.options.onCall?.(call);
      },
    }) : null;
    const game = this.engine!.tick(t);
    this.publish({ ...s, phase: 'playing', game: { ...game }, message: null });
  }

  /** Hits, and broad jumps with it on the foot, can be counted by the AirPod alone, with nobody in the picture. */
  private byAir(s: Active) { const { spec } = s.lesson; return isHit(spec.exercise) || (!s.move && !!this.options.foot?.() && footCounts(spec)); }
  private heard(s: Active, t: number) { return this.byAir(s) && t - this.lastAir < AIR_MS; }

  /** A jump that only the AirPod on the foot felt. */
  felt(rep: Rep) {
    const s = this.current;
    if (s.phase === 'playing' && rep.seenBy === 'airpods' && !isHit(s.lesson.spec.exercise) && this.byAir(s)) this.accept(s, rep, null);
  }

  head(sample: HeadSample) {
    const s = this.current;
    if (!active(s) || s.paused || !Number.isFinite(sample.t)) return;
    this.lastAir = Math.max(this.lastAir, sample.t);
    if (s.phase === 'getReady' && this.byAir(s) && sample.t - this.lastFrame > LOST_MS) {
      this.readySince ??= sample.t;
      if (sample.t - this.readySince >= READY_MS) this.begin(s, sample.t);
      return;
    }
    if (s.phase !== 'playing' || !this.counter || sample.t < this.segmentStart) return;
    if (this.counter instanceof HitCounter) {
      const rep = this.counter.air(sample), now = this.current;
      if (rep && now.phase === 'playing') this.accept(now, rep, null);
    } else this.readings.push(sample);
  }

  jump(clip: JumpClip) {
    const s = this.current;
    if (s.phase !== 'playing' || s.move || clip.exercise !== s.lesson.spec.exercise) return;
    const { takeoff, top, land, rep, frames } = clip;
    // A second delivery can have a longer tail, but it cannot repeat the same flight.
    if (s.lastJump && takeoff <= s.lastJump.land) return;
    if (rep.seenBy === 'airpods' || !(rep.start <= takeoff && takeoff < top && top < land && land <= rep.end)) return;
    if (!frames.length || frames[0].t > takeoff || frames[frames.length - 1].t < land) return;
    if (frames.some((f, i) => !Number.isFinite(f.t) || (i > 0 && (f.t <= frames[i - 1].t || f.t - frames[i - 1].t > LOST_MS)))) return;
    this.accept(s, rep, clip);
  }

  private accept(s: Active, raw: Rep, clip: JumpClip | null) {
    // A fresh MoveCounter has only seen this segment. Its smoothing can put the
    // estimated start a few frames earlier. External clips need a strict time fence.
    if ((clip && raw.start < this.segmentStart) || !Number.isFinite(raw.start)
        || !(raw.start <= raw.bottom && raw.bottom <= raw.end && raw.bottom >= this.segmentStart)
        || !Number.isFinite(raw.end) || raw.end <= (s.reps.at(-1)?.end ?? -Infinity)) return;
    const rep = { ...raw, n: s.reps.length + 1 };
    for (const key of METRICS) {
      if (rep[key] !== undefined && !Number.isFinite(rep[key])) rep[key] = null;
    }
    if (!METRICS.some(k => rep[k] != null)) return;
    if (clip) this.lastFrame = Math.max(this.lastFrame, clip.frames[clip.frames.length - 1].t);
    const game = this.engine!.onRep(rep);
    const lastJump = clip ? { ...clip, rep } : null;
    this.advance({ ...s, reps: [...s.reps, rep], heldMs: this.counter?.held ?? 0, lastJump }, game);
  }

  tick(now: number) {
    const s = this.current;
    if (!active(s) || s.paused || !Number.isFinite(now)) return;
    if (s.phase !== 'rest' && now - this.lastFrame > this.patience && !this.heard(s, now)) {
      if (s.phase === 'playing' || this.readySince !== null) this.interrupt(s, NO_BODY);
      return;
    }
    if (s.phase === 'getReady') return;
    const game = this.engine!.tick(now);
    if (game.phase !== s.game.phase || game.set !== s.game.set || game.cue !== s.game.cue) this.advance(s, game);
  }

  private advance(s: Active, game: GameState) {
    const next = { ...s, game: { ...game } };
    if (game.phase === 'done') return this.finish(next);
    if (game.phase === 'rest' || game.set !== s.game.set || s.phase === 'rest') {
      this.resetTracking();
      const rest = game.phase === 'rest';
      if (!rest) next.game.phase = 'ready';
      this.publish({ ...next, phase: rest ? 'rest' : 'getReady', message: rest ? 'Rest between sets.' : this.words(s.lesson, NO_BODY, s.move), heldMs: 0 });
    } else this.publish({ ...next, message: game.cue });
  }

  stop() {
    const s = this.current;
    if (s.phase === 'home' && s.busy) return this.back();
    if (!active(s)) return;
    this.resetTracking();
    this.engine = null;
    this.select({ source: s.source, lesson: this.wholeOf(s), move: s.move, saved: s.saved });
  }

  back() {
    this.cancelPlan?.();
    this.resetTracking();
    this.engine = null;
    this.publish(home(this.current.progress));
  }

  private finish(s: Active) {
    const today = this.options.today?.() ?? new Date();
    const settled = s.madeUp ? this.shown(s, today) : s.source === 'lesson'
      ? finishLesson(s.progress, s.lesson, s.game, s.reps, today)
      : finishOwnGoal(s.progress, s.lesson.spec, s.game, s.reps, today);
    if (s.source === 'lesson' && (this.path || this.options.lessons) && settled.earned.measured) {
      const unlocked = this.lessons.find(l => !l.optional && statusOf(s.progress, l.id, this.lessons) === 'locked'
        && statusOf(settled.progress, l.id, this.lessons) === 'open');
      settled.earned.unlocked = unlocked?.id ?? null;
    }
    this.engine = null;
    this.resetTracking();
    const nothing = s.madeUp || settled.earned.measured ? null : this.options.unseen?.() ?? 'nobody';
    const result: Result = { ...s, ...settled, phase: 'result', message: null, saveError: null, nothing };
    this.publish(result);
    if (settled.progress !== s.progress) this.persist(result.progress, result);
  }

  /** After a sample: nothing is earned, and the next lesson opens. */
  private shown(s: Active, today: Date): Pick<Result, 'progress' | 'earned'> {
    const { lessons } = this, progress = s.source === 'lesson' ? passOver(s.progress, s.lesson.id) : s.progress;
    const unlocked = lessons.find(l => !l.optional && statusOf(s.progress, l.id, lessons) === 'locked' && statusOf(progress, l.id, lessons) === 'open')?.id ?? null;
    return { progress, earned: {
      finished: true, measured: false, quality: null, stars: 0, newBest: false, xp: 0, level: levelOf(progress.xp).level, leveledUp: false,
      streak: streakOn(progress, today).days, streakGrew: false, dailyGoalReached: false, unlocked,
    } };
  }

  /** Preserve write order when a phone store saves asynchronously. A late failure
   * must not replace a newer screen or replay the settlement. */
  private persist(progress: Progress, result?: Result) {
    const failed = () => {
      if (result && this.current === result) this.publish({ ...result, message: SAVE_FAILED, saveError: SAVE_FAILED });
    };
    const write = () => {
      try {
        const saved = this.options.save(progress);
        if (saved === false) failed();
        if (typeof saved === 'object') return saved.then(ok => { if (ok === false) failed(); }, failed);
      } catch { failed(); }
    };
    const pending = this.saving ? this.saving.then(write) : write();
    if (pending) {
      this.saving = pending;
      void pending.then(() => { if (this.saving === pending) this.saving = undefined; });
    }
  }
}
