import { z } from 'zod';
import { GameSpec, isJump } from '../contract';
import { UNITS, type Unit } from '../learn';
import { checkMove, findMove, Move } from '../moves';
import { jumpPlan, movePlan } from './plans';

export interface LessonPath { unit: Unit; saved: boolean }

const text = z.string().trim().min(1).max(240);
const id = z.string().regex(/^[a-zA-Z0-9][\w-]{0,79}$/);
const lessonId = z.union([id, z.string().regex(/^path:[a-zA-Z0-9][\w-]{0,79}:[a-zA-Z0-9][\w-]{0,79}$/)]);
const spec = GameSpec.extend({
  title: text, why: text, goal: text, move: Move.optional(),
  sets: z.number().int().min(1).max(5),
  repsPerSet: z.number().int().min(1).max(30),
  restSeconds: z.number().int().min(0).max(300),
  rules: GameSpec.shape.rules.min(1).max(8),
}).refine(s => {
  if (s.move && (isJump(s.exercise) || !checkMove({ canMeasure: true, move: s.move, why: '' }).ok)) return false;
  if (!s.move && !isJump(s.exercise) && s.exercise !== 'pushup' && s.exercise !== 'squat') return false;
  const measurable = new Set(['lowAngle']);
  if (isJump(s.exercise)) {
    for (const k of ['heightCm', 'flightMs', 'extendAngle', 'armSwing', 'landAngle', 'impact', 'downMs', 'upMs']) measurable.add(k);
    if (s.exercise === 'broadjump') { measurable.add('distanceCm'); measurable.add('takeoffAngle'); }
  } else {
    if (!s.move || s.move.kind === 'reps') { measurable.add('downMs'); measurable.add('upMs'); }
    if (s.move?.straight ?? s.exercise === 'pushup') measurable.add('lineOff');
    if (!s.airpods || s.airpods === 'ears') { measurable.add('shake'); measurable.add('headTilt'); }
  }
  return s.rules.every(r => measurable.has(r.metric) && Number.isInteger(r.points) && r.points > 0 && r.points <= 100
    && r.cue.trim() && r.cue.length <= 100 && Number.isFinite(r.value) && r.value >= 0)
    && s.rules.reduce((sum, r) => sum + r.points, 0) <= 100;
});
const incoming = z.object({
  id, title: text,
  lessons: z.array(z.object({
    id: lessonId, title: text, teaches: text, how: z.array(text).min(2).max(3),
    needs: z.enum(['camera', 'airpods']), optional: z.boolean(),
    xp: z.number().int().min(1).max(40), spec,
  })).min(5).max(8),
}).refine(u => u.lessons.some(l => !l.optional));

function savedUnit(goal: string): Unit {
  const found = findMove(goal);
  const known = found?.as === 'move' ? found.id : found?.as === 'jump' ? found.exercise : null;
  const library = UNITS.find(u => u.lessons.length && u.lessons.every(l => l.spec.exercise === known));
  if (library) return library;
  // Use the same saved measurements as an offline game until the path library has this move.
  const plan = found?.as === 'jump' ? jumpPlan(found.exercise, goal)
    : found?.as === 'move' ? movePlan(found.move, goal, true) : null;
  if (!plan) return UNITS[0];
  const { lesson } = plan;
  return {
    id: `saved-${known}`, title: lesson.title,
    lessons: lesson.spec.rules.map((rule, i) => ({
      ...lesson, id: `saved-${known}-${i}`, title: rule.cue,
      spec: { ...lesson.spec, title: rule.cue, rules: [{ ...rule, points: 100 }] },
    })),
  };
}

/** Validate the entire reply before replacing any lesson. Never take progress or XP totals from it. */
export function readPath(input: unknown, goal: string): LessonPath {
  const reply = input && typeof input === 'object' && 'unit' in input ? input : { unit: input, saved: false };
  const parsed = incoming.safeParse(reply.unit);
  if (!parsed.success || ('saved' in reply && typeof reply.saved !== 'boolean')) {
    return { unit: savedUnit(goal), saved: true };
  }
  // Scope AI-selected ids so they cannot reuse a built-in lesson's stars or another path's progress.
  const unit = parsed.data;
  unit.lessons.forEach(l => { l.id = `path:${unit.id}:${l.id.split(':').at(-1)}`; });
  if (new Set(unit.lessons.map(l => l.id)).size !== unit.lessons.length) return { unit: savedUnit(goal), saved: true };
  return { unit, saved: 'saved' in reply && reply.saved === true };
}
