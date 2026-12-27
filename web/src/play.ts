import type { FromStage, ToStage } from '../../mobile/src/link';
import { Session, type SessionState } from './app';
import { type GameSpec, isHit, isJump, type JumpClip, type Rep } from './contract';
import type { Feel } from './feel';
import type { AirSample } from './head';
import type { HitOptions } from './hits';
import { JumpWatcher, SIDE_ON } from './jump';
import type { Lesson, Progress } from './learn';
import { findMove, type Move, MOVES } from './moves';
import { assess, bestJump, jumpCm } from './screens/stats';
import type { PoseFrame } from './types';

/** How long the measured jump stays up after its replay, and when a replay that never ends is given up. */
const HOLD_MS = 700, STUCK_MS = 15_000;
/** Nobody in the picture for this long, and the coach says so. */
const GONE_MS = 2500;
/** The session gives up on a player after 600 ms without a body. A busy Mac can stall for longer than that, so a jump game waits this long. */
const HOLD_ON_MS = 1500, PATIENCE_MS = 500;

export const isActive = (s: SessionState) => s.phase === 'getReady' || s.phase === 'playing' || s.phase === 'rest';

interface Parts {
  stage(m: ToStage): void;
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
}

/**
 * Joins the parts: tracked bodies go in, and the session, the jumps, the 3D court and the sounds follow.
 * It draws nothing and reads no clock. Every time is on the performance.now() clock, in milliseconds.
 */
export class Play {
  session!: Session;
  /** The jump being shown again. The result waits for it. */
  replay: JumpClip | null = null;
  /** Why the last jump did not count. */
  missed: string | null = null;
  private watcher: JumpWatcher | null = null;
  private was: SessionState | null = null;
  private off?: () => void;
  private now = 0;
  private seenAt = 0;
  private until = Infinity;
  /** What ask() wants played, for the session to check and take. */
  private wanted: unknown = null;

  constructor(private readonly o: Parts) {}

  /** Starts at home, with these lessons or the built-in ones. */
  open(progress: Progress, lessons?: Lesson[]) {
    this.off?.();
    this.was = null;
    this.session = new Session({ progress, lessons, save: this.o.save, planGame: async () => this.wanted,
      // A hit is answered the moment it lands. Whether it was a good one follows with the count.
      onHit: (h) => { this.o.sound.tap(); this.o.onHit?.(h); }, onCall: (c) => this.o.onCall?.(c) });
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

  /** Every tracked frame with a body in it. Leave out the frames without one: tick() notices when they stop. */
  body(f: PoseFrame, seen?: number[]) {
    // Back in time: the session is told he was there. Only it hears that. A jump is measured from real frames alone.
    if (this.waiting) for (let t = this.seenAt + PATIENCE_MS; f.t - this.seenAt < HOLD_ON_MS && t < f.t; t += PATIENCE_MS) this.session.frame({ ...f, t });
    this.seenAt = f.t;
    this.o.stage({ k: 'pose', f });
    const { phase } = this.session.state;
    this.session.frame(f);
    if (phase === 'getReady' && this.session.state.phase === 'playing') this.watcher?.begin(f.t);
    const clip = this.watcher?.push(f, seen);
    if (!clip) return;
    const before = this.lastClip();
    this.session.jump(clip);
    if (this.lastClip() !== before || (phase !== 'getReady' && phase !== 'playing')) return;
    this.missed = this.session.state.phase === 'getReady' ? 'That jump did not count: the camera lost you. Jump again.' : 'That jump did not count: it was not seen from start to landing.';
    this.o.draw();
  }

  /** Seen from the front there are no knees or arms to measure, and no distance. Better said before the jump. */
  get facing(): boolean {
    const { phase } = this.session.state;
    return (phase === 'getReady' || phase === 'playing') && !this.replay && (this.watcher?.turned ?? 0) > SIDE_ON;
  }

  air(s: AirSample) {
    this.session.head(s);
    this.watcher?.air(s);
  }

  /** A jump game is on, where a short stall costs nothing. A push-up in the middle of a stall could be counted wrong. */
  private get waiting() { return !!this.watcher && this.session.state.phase === 'playing'; }

  /** About ten times a second. */
  tick(now: number) {
    this.now = now;
    this.session.tick(this.waiting && now - this.seenAt < HOLD_ON_MS ? Math.min(now, this.seenAt + PATIENCE_MS) : now);
    if (this.replay && now >= this.until) this.endReplay();
    if (this.session.state.phase === 'getReady' && !this.replay && now - this.seenAt > GONE_MS) this.o.sound.cantSeeYou();
  }

  /** What the 3D court says back while it plays a jump. */
  moment(at: Extract<FromStage, { k: 'moment' }>['at'] | 'number') {
    const { replay } = this, s = this.session.state;
    if (!replay) return;
    if (at === 'end') { this.until = this.now + HOLD_MS; return; }
    if (at !== 'number') return this.o.sound.moment(at);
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
    this.until = this.now + STUCK_MS;
    // The player stands still for a while first. The replay starts just before the dip.
    const { frames, rep: { start } } = clip;
    this.o.stage({ k: 'replay', jump: { ...clip, frames: frames.filter((f) => f.t >= start - 300) } });
  }

  /** The last jump that counted in this game. */
  lastClip() { const s = this.session.state; return 'lastJump' in s ? s.lastJump : null; }

  private changed(s: SessionState) {
    const { was } = this, { sound, stage } = this.o;
    this.was = s;
    const played = was && isActive(was);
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
        this.watcher = isJump(spec.exercise) ? new JumpWatcher({ exercise: spec.exercise as JumpClip['exercise'], bodyHeightCm: this.o.height(), place: spec.airpods }) : null;
      }
      const before = was && 'reps' in was ? was.reps.length : 0, rep = s.reps.at(-1);
      if (rep && s.reps.length > before) {
        const { outcome, cue } = assess(spec.rules, rep), good = outcome === 'good';
        this.missed = null;
        sound.rep(s.game.rep || spec.repsPerSet, good, cue);
        stage({ k: 'form', v: s.game.form });
        stage({ k: 'rep', good });
        if (s.lastJump) {
          this.show(s.lastJump);
          this.o.onJump?.(s.lastJump);
        } else this.o.onRep?.(rep);
      }
      if (s.phase !== was?.phase) {
        if (s.phase === 'playing') sound.ready();
        else if (s.phase === 'rest') sound.setDone(true);
        else if (s.phase === 'getReady' && was?.phase === 'rest') sound.restOver();
        else if (s.phase === 'result' && !this.replay) sound.lessonDone();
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
    // Only this scene clears the replay from the court.
    this.o.stage({ k: 'scene', name: 'ready' });
    this.scene();
    if (this.session.state.phase === 'result') this.o.sound.lessonDone();
    this.o.draw();
  }
}
