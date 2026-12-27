import { GameSpec, isHit, isJump } from '../contract';
import { BROAD_GAME, HIGH_GAME, PUSHUP_GAME } from '../fixtures';
import { type Lesson, OWN_GOAL_XP } from '../learn';
import { checkMove, type Move, MOVES, rulesFor } from '../moves';

export interface Plan {
  lesson: Lesson;
  source: 'lesson' | 'goal';
  saved: boolean;
  /** Null for jumps, which arrive as complete clips, and for hits, which hits.ts counts. Use the move name for display. */
  move: Move | null;
}

export function lessonPlan(lesson: Lesson, source: Plan['source'] = 'lesson', saved = false): Plan {
  const spec: GameSpec & { move?: Move } = lesson.spec;
  const move = spec.move ?? (isJump(spec.exercise) || isHit(spec.exercise) ? null : spec.exercise === 'pushup' ? MOVES.pushup : MOVES.squat);
  return { lesson, source, saved, move };
}

/** Until GameSpec accepts "move", only the engine's exercise family is approximate.
 * Never use that family to identify, display, persist or count the actual movement. */
function specFor(move: Move, goal: string): GameSpec & { move: Move } {
  const base = {
    title: move.name, goal, move, sets: 1, repsPerSet: move.kind === 'hold' ? 3 : move === MOVES.pushup && /^10 push[- ]?ups?$/i.test(goal) ? 10 : 5,
    restSeconds: 20, rules: rulesFor(move), why: move.how[0] || move.cue,
  };
  if (move !== MOVES.pushup && move !== MOVES.squat) {
    const parsed = GameSpec.safeParse({ ...base, exercise: 'move' });
    if (parsed.success) return { ...parsed.data, move };
  }
  return { ...base, exercise: move.position === 'faceDown' || move.joint === 'elbow' ? 'pushup' : 'squat' };
}

function own(spec: GameSpec, saved: boolean): Plan {
  const lesson: Lesson = {
    id: 'own-goal', title: spec.title, teaches: spec.goal, how: [spec.why],
    needs: 'camera', optional: false, xp: OWN_GOAL_XP, spec,
  };
  const plan = lessonPlan(lesson, 'goal', saved);
  const defaults = plan.move?.how ?? ['Stand side on to the camera.', 'Keep your whole body and landing in view.'];
  if (defaults.length) lesson.how = defaults.slice();
  return plan;
}

export const movePlan = (move: Move, goal: string, saved: boolean) => own(specFor(move, goal), saved);
export function jumpPlan(exercise: 'broadjump' | 'highjump', goal: string) {
  const game = exercise === 'broadjump' ? BROAD_GAME : HIGH_GAME;
  return own({ ...game, goal }, true);
}
export const fallback = () => own(PUSHUP_GAME, true);

const within = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;

/** Accept Mario's planGame reply, or a movement description from the on-device planner. */
export function plannedGoal(goal: string, reply: unknown): Plan | { why: string } {
  if (!reply || typeof reply !== 'object') return fallback();
  if ('canMeasure' in reply) {
    const answer = checkMove(reply);
    if (answer.ok) return movePlan(answer.move, goal, false);
    return reply.canMeasure === false ? { why: answer.why } : fallback();
  }
  if (!('spec' in reply) || !('saved' in reply) || typeof reply.saved !== 'boolean') return fallback();
  const parsed = GameSpec.safeParse(reply.spec);
  if (!parsed.success) return fallback();
  const s = parsed.data;
  if (!within(s.sets, 1, 5) || !within(s.repsPerSet, 1, 30) || !within(s.restSeconds, 0, 300)
      || !s.title.trim() || !s.rules.length || s.rules.some(r => r.points <= 0)) return fallback();
  return own(s, reply.saved);
}
