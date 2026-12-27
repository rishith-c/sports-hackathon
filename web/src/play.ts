import type { FromStage, ToStage } from '../../mobile/src/link';
import { type FootCue, footCounts, footCue, type FootJump, FootJumps } from './air/foot';
import { Session, type SessionState, type Unseen } from './app';
import { type GameSpec, isHit, isJump, type JumpClip, type Place, type Rep } from './contract';
import type { Feel } from './feel';
import type { AirSample } from './head';
import type { HitOptions } from './hits';
import { JumpWatcher, legSeen, TOO_FAR_TURNED, wholeSeen } from './jump';
import type { Lesson, Progress } from './learn';
import { Loop, type LoopKind, type LoopState, type Try } from './loop';
import { MadeUp } from './madeup';
import { findMove, frontOn, isPushup, type Move, MOVES, NO_ARMS, pushupSeen } from './moves';
import { assess, bestJump, jumpCm } from './screens/stats';
import { SPORTS } from './sports';
import { J, type PoseFrame } from './types';

/** Give the film time to start, then wait only as long as the replay keeps moving. */
const HOLD_MS = 700, START_MS = 12_000, STUCK_MS = 7500;
/** Nobody in the picture for this long, and the coach says so. */
const GONE_MS = 2500;
/** The session gives up on a player after 600 ms without a body. A busy Mac can stall for longer than that, so a jump game waits this long. */
const HOLD_ON_MS = 1500, PATIENCE_MS = 500;

/** The answer to the last try of a drill stays this long before the full jumps begin. */
const READ_MS = 2500;
/** A set that waits this long for a body it can use is stuck, and the player gets a way on. */
const WAIT_MS = 3000;
/** Too near for this long, and the player is asked to step back. */
const CLOSE_MS = 400;
/** Without a new picture or a new body for this long, it is not there. */
const FRESH_MS = 1000;
/** The camera and the foot saw the same landing when they are this close. */
const SAME_JUMP_MS = 600;
const STEPPED = 'Stand still after you land. That one did not count.';
/** A sample that does not come to its end by itself is ended. */
const SAMPLE_MS = 25_000, SAMPLE_HEIGHT = 178;

/**
 * The part of the body a game needs: shoulders for hits of the hand, which work at a desk, head, shoulders and arms for push-ups, which
 * work right in front of the laptop, and for everything else the legs.
 */
function usable(f: PoseFrame, spec: GameSpec, move: Move | null, playing: boolean): boolean {
  if (isPushup(move)) return pushupSeen(f) || legSeen(f) || (playing && frontOn(f));
  const seen = (i: number) => !f.picture || (f.picture[i * 3 + 2] >= 0.5 && f.picture[i * 3 + 1] <= 1.02);
  return isHit(spec.exercise) ? seen(J.leftShoulder) || seen(J.rightShoulder) : isJump(spec.exercise) ? wholeSeen(f) : legSeen(f);
}

export interface Stuck {
  why: Unseen;
  /** How long the set has been waiting. */
  ms: number;
  /** Where the last body was in the picture, as in PoseFrame. */
  picture: number[] | null;
  /** The AirPod on the foot counted this game, and then it stopped sending. */
  gone?: true;
}

export const isActive = (s: SessionState) => s.phase === 'getReady' || s.phase === 'playing' || s.phase === 'rest';

interface Parts {
  /** Return false on a replay when the court is still loading or unavailable. */
  stage(m: ToStage): boolean | void;
  sound: Feel;
  /** Centimetres, or null when the player has not said. Without it a broad jump has no distance. */
  height(): number | null;
  save(p: Progress): boolean | void;
  /** Something on screen may have to change. */
  draw(): void;
  /** A jump that counted, the moment it is measured. */
  onRep?(rep: Rep): void;
  onJump?(clip: JumpClip): void;
  /** A hand hits, before it is counted: for the flash on screen. */
  onHit?: HitOptions['onHit'];
  /** A combination to say out loud, such as "jab, cross". The session's message shows it at the same moment, and the time runs from here. */
  onCall?: HitOptions['onCall'];
  /** A try in a drill, against the one before: for one short word and the number, out loud. */
  onTry?(t: Try, loop: LoopState): void;
}

/**
 * Joins the parts: tracked bodies go in, and the session, the jumps, the 3D court and the sounds follow.
 * It draws nothing and reads no clock. Every time is on the performance.now() clock, in milliseconds.
 */
export class Play {
  session!: Session;
  /** The jump being shown again. The result waits for it. */
  replay: JumpClip | null = null;
  /** Where the player wears the AirPod, as picked on its page. */
  wearing: Place = 'ears';
  /** The jumps of this game that the AirPod on the foot felt, also those the camera measured. */
  foot: FootJump[] = [];
  private feet = new FootJumps();
  /** Why the last jump did not count. */
  missed: string | null = null;
  private watcher: JumpWatcher | null = null;
  private was: SessionState | null = null;
  private off?: () => void;
  private now = 0;
  /** The last body this game could use, the last body at all, the last picture, the last AirPod reading, and since when the set waits. */
  private seenAt = 0;
  private bodyAt = -Infinity;
  private pictureAt = -Infinity;
  private airAt = -Infinity;
  /** The last reading had a direction. Without one no jump can be measured from the foot, and the camera has to. */
  private aimed = false;
  /** When this game began. */
  private began = 0;
  private waitsFrom = 0;
  private picture_: number[] | null = null;
  /** The made-up player, while a sample runs. */
  private player: MadeUp | null = null;
  private playerUntil = 0;
  private learning: Loop | null = null;
  /** The next step of the loop starts then. */
  private onAt = Infinity;
  private until = Infinity;
  private announced = false;
  /** What ask() wants played, for the session to check and take. */
  private wanted: unknown = null;

  constructor(private readonly o: Parts) {}

  /** Starts at home, with these lessons or the built-in ones. */
  open(progress: Progress, lessons?: Lesson[]) {
    this.off?.();
    this.was = null;
    this.session = new Session({ progress, lessons, save: this.o.save, planGame: async () => this.wanted,
      // A hit is answered the moment it lands. Whether it was a good one follows with the count.
      onHit: (h) => { this.o.sound.tap(); this.o.onHit?.(h); }, onCall: (c) => this.o.onCall?.(c), unseen: () => this.unseen, foot: () => this.wearing === 'foot' && this.aimed });
    this.off = this.session.subscribe((s) => this.changed(s));
  }

  /** A game that is no lesson: a movement the coach described, or a game with other numbers. The session checks it first. */
  async ask(what: Move | GameSpec) {
    const move = 'joint' in what ? what : null, known = move && findMove(move.name);
    // Any name the library knows would start the library's movement: "pistol squat" is not its squat.
    if (known?.as === 'move' && known.move.name === move!.name) return this.session.goal(move!.name);
    this.wanted = move ? { canMeasure: true, move, why: '' } : { spec: what, saved: false };
    await this.session.goal('Your coach made this one for you.');
    this.wanted = null;
  }

  /** Every picture that was looked at, also with nobody in it. So the game knows a dark camera from an empty room. */
  picture(t: number) { this.pictureAt = t; }

  /**
   * Set once a set has waited three seconds for a body it can use. It clears by itself as soon as the body is good.
   * Until then the game stays at "ready": it does not start, and nothing counts.
   */
  get stuck(): Stuck | null {
    const s = this.session.state;
    if ((s.phase !== 'getReady' && s.phase !== 'playing') || s.paused || this.replay || this.player || this.byHand(s.lesson.spec)) return null;
    const ms = this.now - Math.max(this.seenAt, this.waitsFrom);
    const { unseen } = this;
    // Something else than the arms is missing: the session says what, in the same place.
    if (ms < WAIT_MS || (unseen === 'arms' && s.message !== NO_ARMS)) return null;
    return { why: unseen, ms, picture: unseen === 'feet' || unseen === 'arms' ? this.picture_ : null, ...(this.feels(s.lesson.spec) && this.airAt > this.began && { gone: true as const }) };
  }

  private get unseen(): Unseen { const s = this.session.state; return this.now - this.bodyAt < FRESH_MS ? ('move' in s && isPushup(s.move) ? 'arms' : 'feet') : this.now - this.pictureAt < FRESH_MS ? 'nobody' : 'camera'; }

  /**
   * The player has to step back: a body is there, but not all of it, for longer than a short slip of the tracker. From then on the last
   * number and its line leave the picture. During the replay he walks back to the start, and nothing is asked.
   */
  get back(): boolean {
    const s = this.session.state;
    return 'game' in s && isActive(s) && !this.replay && !this.player && !this.byHand(s.lesson.spec) && this.unseen === 'feet' && this.now - this.seenAt > CLOSE_MS;
  }

  /** The game runs on the AirPod in the hand alone, so nothing has to be said about the camera. */
  get handOnly(): boolean { const s = this.session.state; return 'game' in s && this.byHand(s.lesson.spec) && this.now - this.seenAt > FRESH_MS; }

  /** The AirPod on the foot counts this game, so the coach does not ask anybody to step back for the camera. */
  get byFoot(): boolean { const s = this.session.state; return 'game' in s && this.feels(s.lesson.spec) && this.byHand(s.lesson.spec); }

  /** The foot can count this game, as long as its AirPod sends. */
  private feels(spec: GameSpec) { return this.wearing === 'foot' && this.aimed && footCounts(spec); }

  /** The AirPod counts alone, with nobody in the picture: hits in the hand, broad jumps on the foot. */
  private byHand(spec: GameSpec) { return (isHit(spec.exercise) || this.feels(spec)) && this.now - this.airAt < FRESH_MS; }

  /** The one thing to work on after a jump that the foot felt, with what was measured. Null without one. */
  get footCue(): FootCue | null { return footCue(this.foot); }

  /** Three broad jumps for the AirPod on the foot alone: no camera is needed, so it can start at once. */
  footJumps() {
    this.learning = null;
    this.was = null;
    const how = ['Put one AirPod on your foot.', 'Stand still, then jump as far as you can.', 'Hold the landing until you hear the number.'];
    const spec: GameSpec = { title: 'Jump with your AirPod', goal: 'Jump further', exercise: 'broadjump', sets: 1, repsPerSet: 3, restSeconds: 0, airpods: 'foot', why: how[1],
      rules: [{ metric: 'distanceCm', is: 'atLeast', value: 1, cue: 'Jump', points: 100 }] };
    this.session.begins({ id: 'foot-jumps', title: spec.title, teaches: spec.goal, how, needs: 'camera', optional: false, xp: 0, spec }, 'goal');
  }

  /**
   * The AirPod on the foot. With the camera a jump is one try: the camera gives the distance, the foot take-off, landing and legs. A jump
   * the camera did not measure counts by the foot alone.
   */
  private onFoot(s: AirSample) {
    const jump = this.feet.push(s), { walked } = this.feet, { state } = this.session;
    // The foot's news of the last jump comes when the game is over already.
    if (!('game' in state) || state.lesson.spec.exercise !== 'broadjump') return;
    if (jump) {
      this.foot = [...this.foot, jump];
      this.missed = null;
      const { heelUp, takeoff, land, still, airMs, distanceCm } = jump, clip = this.lastClip();
      if (!clip || Math.abs(clip.land - land) > SAME_JUMP_MS) this.session.felt({
        n: 1, start: heelUp, bottom: Math.min(heelUp, takeoff), end: still, seenBy: 'airpods', flightMs: airMs?.value ?? null, distanceCm: distanceCm?.value ?? null,
        lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null,
      });
    // The camera counts a jump with steps after it.
    } else if (walked !== null && this.feels(state.lesson.spec) && state.phase === 'playing' && !this.replay && !(Math.abs((this.lastClip()?.land ?? -Infinity) - walked) < SAME_JUMP_MS)) this.missed = STEPPED;
    else return;
    this.o.draw();
  }

  /**
   * One try by the made-up player, through the same count, replay and result. The state and the jump say `madeUp`. It earns
   * nothing, no part that saves or speaks hears about it, and the next lesson opens.
   */
  sample() {
    this.was = null;
    if (!this.session.sample()) return;
    this.player = new MadeUp((f) => { if (this.player) this.take(f); });
    this.playerUntil = this.now + SAMPLE_MS;
    this.o.draw();
  }

  /** Leaves this lesson without a star. The next one opens. */
  skip() { this.next(); }

  /** Opens the next lesson, always. */
  next() { this.session.next(); }

  /** The first boxing lesson, right away. Head, shoulders and arms are enough for it, so it works sitting at a desk. */
  sitting() { this.learning = null; this.was = null; this.session.begins(SPORTS.flatMap((u) => u.lessons).find((l) => l.spec.exercise === 'punch')!); }

  /** The learning loop that is on, or null. On 'weakest' and 'result' its card is shown, on the other steps the game. */
  get loop(): LoopState | null { return this.learning?.state ?? null; }

  /** Two jumps, the weakest thing, a drill for it, two jumps again, before against after. */
  learn(exercise: LoopKind) { this.learning = new Loop(exercise); this.step(); }

  /** The button on a card of the loop. */
  go() { this.learning?.go(); this.step(); }

  private step() {
    this.onAt = Infinity;
    const lesson = this.learning?.lesson();
    if (lesson) { this.was = null; this.session.begins(lesson, 'goal'); }
    this.o.draw();
  }

  /** The tries of this step are done. */
  private stepDone() {
    if (!this.learning) return;
    const drill = this.learning.state.step === 'drill';
    this.learning.finish(this.unseen);
    if (this.learning.lesson()) { if (drill) this.onAt = this.now + READ_MS; else this.step(); } else this.o.sound.lessonDone();
  }

  /**
   * Every tracked frame with a body in it, as the tracker gave it: everything is measured on that one. `figure` is the steadied body of
   * the same picture, for the screen only: it can hold the legs still through a real jump. Leave out the frames without a body: tick()
   * notices when they stop.
   */
  body(f: PoseFrame, seen?: number[], figure = f) {
    this.pictureAt = this.bodyAt = f.t;
    this.picture_ = f.picture ?? null;
    // The made-up player has the court for a moment.
    if (this.player) return;
    const s = this.session.state;
    // Someone who leans or sits at a desk must not start a set or use up a try.
    if ('game' in s && isActive(s) && !usable(f, s.lesson.spec, s.move, s.phase === 'playing')) {
      // It says which part of the player is missing.
      if (isPushup(s.move)) this.session.frame(f);
      this.o.stage({ k: 'pose', f: figure });
      // The tracker can be unsure of a leg in the middle of a jump. The watcher gets that picture too, and decides at the end.
      if (s.phase === 'playing' && legSeen(f)) this.jumped(f, seen);
      return;
    }
    this.take(f, seen, figure);
  }

  /** A picture where the tracker missed the player for a moment: the figure goes on, and nothing is measured. */
  figure(f: PoseFrame) { if (!this.player) this.o.stage({ k: 'pose', f }); }

  private take(f: PoseFrame, seen?: number[], figure = f) {
    // Back in time: the session is told he was there. Only it hears that. A jump is measured from real frames alone.
    if (this.waiting) for (let t = this.seenAt + PATIENCE_MS; f.t - this.seenAt < HOLD_ON_MS && t < f.t; t += PATIENCE_MS) this.session.frame({ ...f, t });
    this.seenAt = f.t;
    this.o.stage({ k: 'pose', f: figure });
    const { phase } = this.session.state;
    this.session.frame(f);
    if (phase === 'getReady' && this.session.state.phase === 'playing') this.watcher?.begin(f.t);
    this.jumped(f, seen);
  }

  private jumped(f: PoseFrame, seen?: number[]) {
    const clip = this.watcher?.push(f, seen), { phase } = this.session.state;
    if (!clip) return;
    if (this.player) clip.madeUp = true;
    const before = this.lastClip();
    this.session.jump(clip);
    if (this.lastClip() !== before || (phase !== 'getReady' && phase !== 'playing')) return;
    this.missed = this.session.state.phase === 'getReady' ? 'Stand still for a moment, then jump.' : 'Stand still for a moment, then jump. I need to see you from head to feet.';
    this.o.draw();
  }

  /** From the front a broad jump has no distance, which is worth one line before the first jump. Everything else works from any side. */
  get facing(): boolean {
    const s = this.session.state;
    return s.phase === 'getReady' && s.lesson.spec.exercise === 'broadjump' && !s.reps.length && !this.replay && (this.watcher?.turned ?? 0) > TOO_FAR_TURNED;
  }

  air(s: AirSample) {
    this.airAt = s.t;
    this.aimed = !!s.q;
    if (this.player) return;
    this.session.head(s);
    if (this.wearing === 'foot') this.onFoot(s); else this.watcher?.air(s);
  }

  /** A jump game is on, where a short stall costs nothing. A push-up in the middle of a stall could be counted wrong. */
  private get waiting() { return !!this.watcher && this.session.state.phase === 'playing'; }

  /** About ten times a second. */
  tick(now: number) {
    this.now = now;
    this.player?.step(now, this.session.state, !!this.replay);
    if (this.player && !this.replay && now > this.playerUntil) this.next();
    if (now >= this.onAt) this.step();
    this.session.tick(this.waiting && now - this.seenAt < HOLD_ON_MS ? Math.min(now, this.seenAt + PATIENCE_MS) : now);
    if (this.replay && now >= this.until) {
      if (!this.announced) this.moment('number');
      this.endReplay();
    }
    const s = this.session.state;
    if (s.phase !== 'getReady' || s.paused || this.replay || this.player || this.byHand(s.lesson.spec)) return;
    const { unseen } = this, gone = now - Math.max(this.seenAt, this.waitsFrom);
    if (gone > FRESH_MS && unseen !== 'camera' && unseen !== 'arms') this.session.frame(null, { tooClose: unseen === 'feet' });
    // Before the first picture the camera or the tracking is only starting: nobody is missing yet.
    if (gone > GONE_MS && this.pictureAt > -Infinity) { if (unseen === 'feet') this.o.sound.cantSeeYou(true); else this.o.sound.cantSeeYou(); }
  }

  /** What the 3D court says back while it plays a jump. */
  moment(at: Extract<FromStage, { k: 'moment' }>['at'] | 'number') {
    const { replay } = this, s = this.session.state;
    if (!replay) return;
    if (at === 'end') { this.until = this.now + HOLD_MS; return; }
    this.until = this.now + STUCK_MS;
    if (at !== 'number') return this.o.sound.moment(at);
    if (this.announced) return;
    this.announced = true;
    const cm = jumpCm(replay.exercise, replay.rep), reps = 'reps' in s ? s.reps : [];
    if (cm !== null) this.o.sound.measured(Math.round(cm), reps.length > 1 && cm >= (bestJump(replay.exercise, reps) ?? Infinity));
  }

  /** Shows the last jump one more time. */
  again() {
    const clip = this.lastClip();
    if (clip && !this.replay) { this.show(clip); this.o.draw(); }
  }

  private show(clip: JumpClip) {
    this.replay = clip;
    this.announced = false;
    this.until = this.now + START_MS;
    // The player stands still for a while first. The replay starts just before the dip.
    const { frames, rep: { start } } = clip;
    if (this.o.stage({ k: 'replay', jump: { ...clip, frames: frames.filter((f) => f.t >= start - 300) } }) === false) {
      // The result and the next try do not depend on the court.
      this.moment('number');
      this.replay = null;
    }
  }

  /** The last jump that counted in this game. */
  lastClip() { const s = this.session.state; return 'lastJump' in s ? s.lastJump : null; }

  private changed(s: SessionState) {
    const { was } = this, { sound, stage } = this.o;
    this.was = s;
    const played = was && isActive(was);
    if (s.phase === 'getReady' && was?.phase !== 'playing' && was?.phase !== 'getReady') this.waitsFrom = this.now;
    if (!('game' in s) || s.phase === 'result') this.player = null;
    if (!('game' in s)) { this.learning = null; this.onAt = Infinity; }
    if (!('game' in s)) {
      this.watcher = null;
      this.missed = null;
      if (this.replay || played) sound.stop();
      this.replay = null;
      if (s.phase === 'lesson') {
        // The court can only show these.
        const { exercise } = s.lesson.spec, name = s.move?.name;
        stage({ k: 'move', name: isJump(exercise) || isHit(exercise) ? exercise : name === MOVES.pushup.name ? 'pushup' : name === MOVES.squat.name ? 'squat' : null });
      }
    } else {
      const { spec } = s.lesson;
      if (s.phase === 'getReady' && !played) {
        this.replay = null;
        this.missed = null;
        this.foot = [];
        this.began = this.now;
        this.watcher = isJump(spec.exercise) ? new JumpWatcher({ exercise: spec.exercise as JumpClip['exercise'], bodyHeightCm: s.madeUp ? SAMPLE_HEIGHT : this.o.height(), place: spec.airpods }) : null;
      }
      const before = was && 'reps' in was ? was.reps.length : 0, rep = s.reps.at(-1);
      if (rep && s.reps.length > before) {
        const { outcome, cue } = assess(spec.rules, rep), good = outcome === 'good';
        this.missed = null;
        const loop = s.madeUp ? null : this.learning, answer = loop?.add(rep, s.lastJump ? (rep.distanceCm != null && spec.exercise === 'broadjump' ? s.lastJump.distanceErrorCm : s.lastJump.heightError) ?? null : this.foot.at(-1)?.distanceCm?.off ?? null);
        // The first and the last two jumps are only measured, so nothing is said about them.
        sound.rep(s.game.rep || spec.repsPerSet, good || (!!loop && !answer), answer || !loop ? cue : null);
        if (loop && answer) this.o.onTry?.(answer, loop.state);
        stage({ k: 'form', v: s.game.form });
        stage({ k: 'rep', good });
        if (s.lastJump) {
          this.show(s.lastJump);
          if (!s.madeUp) this.o.onJump?.(s.lastJump);
        } else if (!s.madeUp) this.o.onRep?.(rep);
      }
      if (s.phase !== was?.phase) {
        if (s.phase === 'playing') sound.ready();
        else if (s.phase === 'rest') sound.setDone(true);
        else if (s.phase === 'getReady' && was?.phase === 'rest') sound.restOver();
        else if (s.phase === 'result' && !this.replay) { if (this.learning && !s.madeUp) this.stepDone(); else sound.lessonDone(); }
      }
    }
    this.scene();
    this.o.draw();
  }

  private scene() {
    if (this.replay) return;
    const { phase } = this.session.state;
    this.o.stage({ k: 'scene', name: phase === 'home' ? 'home' : phase === 'lesson' ? 'plan' : phase === 'playing' ? 'play' : phase === 'result' ? 'result' : 'ready' });
  }

  private endReplay() {
    this.replay = null;
    this.waitsFrom = this.now;
    // Only this scene clears the replay from the court.
    this.o.stage({ k: 'scene', name: 'ready' });
    this.scene();
    const s = this.session.state;
    if (s.phase === 'result') { if (this.learning && !s.madeUp && this.onAt === Infinity) this.stepDone(); else this.o.sound.lessonDone(); }
    this.o.draw();
  }
}
