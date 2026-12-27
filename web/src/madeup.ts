import { Athlete, KEY, shift } from '../../mobile/src/flow/athlete';
import { jumpFor, mistakeAt, repFor } from '../../mobile/src/flow/practice';
import type { SessionState } from './app';
import { type Demo, DEMOS } from './arena/demos';
import { isHit, isJump, type Punch, PUNCHES } from './contract';
import { DRILL_DEMOS } from './drill-demos';
import { hitFor, Hitter } from './madeup-hits';
import { MOVES } from './moves';
import type { PoseFrame } from './types';

const STEP_MS = 1000 / 30, SLOW_MS = 2500;
/** The example of an exercise that has no games of its own, such as pull-ups. Jumps, squats, push-ups and hits have a player who also makes mistakes. */
function demoOf(s: SessionState): Demo | null {
  const move = 'move' in s ? s.move : null, id = move && move.name !== MOVES.squat.name && move.name !== MOVES.pushup.name && Object.entries(MOVES).find(([, m]) => m.name === move.name)?.[0];
  return (move && DRILL_DEMOS[move.name]) || (id && DEMOS[id]) || null;
}

/**
 * A made-up player for ?practice, with no camera: does what the game asks, first with one mistake of each kind.
 * Everything it does goes through the same measuring as a real person. The page must say that it is made up.
 */
export class MadeUp {
  private a: Athlete | null = null;
  private sent = 0;
  private asked = -1;
  private hitter: Hitter | null = null;
  /** When the example of an exercise began. */
  private from = 0;
  /** What was called out, and the punches still to answer it with. */
  private heard: string | null = null;
  private todo: Punch[] = [];

  constructor(private readonly body: (f: PoseFrame) => void) {}

  step(now: number, s: SessionState, replaying: boolean) {
    if (s.phase !== 'getReady' && s.phase !== 'playing' && s.phase !== 'rest') { this.a = null; return; }
    const { spec } = s.lesson, done = s.reps.length, demo = demoOf(s);
    if (demo) {
      if (now - this.sent > 1500) this.sent = now;
      // He gets into place, waits there for the start, and then goes on without a pause.
      if (s.phase !== 'playing') this.from = now;
      for (; this.sent <= now; this.sent += STEP_MS) this.body({ ...demo.pose((Math.max(0, this.sent - this.from) / 1000) % demo.long), t: this.sent });
      return;
    }
    if (!this.a) {
      this.a = new Athlete(spec.exercise, now, shift(KEY.stand, -0.9)).walk(0.9, 1300);
      if (!isJump(spec.exercise)) this.a.intoPosition();
      this.sent = now;
      this.asked = -1;
      this.hitter = isHit(spec.exercise) ? new Hitter(spec.exercise) : null;
    }
    const a = this.a, { hitter } = this;
    if (hitter) {
      // A beat does not wait for the last hit to be measured.
      if (s.phase === 'playing' && spec.calls && s.message !== this.heard) {
        this.heard = s.message;
        const called = (s.message ?? '').split(', ').filter((w): w is Punch => PUNCHES.some((p) => p === w));
        // He needs a moment to answer.
        if (called.length) { this.todo = called; hitter.end = now + 350; }
      }
      if (s.phase === 'playing' && now > hitter.end && (!spec.calls || this.todo.length)) {
        const next = this.todo.shift();
        hitter.hit(Math.max(now, a.end), { ...hitFor(spec, hitter.count, next), ...(next && { beat: 420 }) });
      }
      if (now - this.sent > 1500) this.sent = now;
      for (; this.sent <= now; this.sent += STEP_MS) this.body(hitter.on(a.body(this.sent).frame));
      a.forget(now - 2000);
      return;
    }
    // The next one, once the last one has been measured. Again when it was not.
    if (s.phase === 'playing' && !replaying && now > a.end + (this.asked === done ? SLOW_MS : 0)) {
      const wrong = mistakeAt(spec, done, spec.sets * spec.repsPerSet);
      a.until(now).to(null, 600);
      if (isJump(spec.exercise)) {
        const from = a.pose(a.end).ankle[0];
        a.jump(jumpFor(spec, wrong));
        const far = a.pose(a.end).ankle[0] - from;
        if (far > 0.3) a.to(null, 1500).walk(-far);
      } else a.rep(repFor(spec, wrong));
      this.asked = done;
    }
    if (now - this.sent > 1500) this.sent = now;
    for (; this.sent <= now; this.sent += STEP_MS) this.body(a.body(this.sent).frame);
    a.forget(now - 2000);
  }
}
