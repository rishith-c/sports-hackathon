import { z } from 'zod';
import { type Exercise, EXERCISES, METRICS, type Rule } from '../../src/contract';
import { SKILLS, type SkillId, skillOf } from './skills';
import { WORDS } from './words';

/**
 * The first look: up to three free tries before the plan. The page sends it to /api/path as `saw`, next to `goal`, and nothing in it
 * is trusted. Here is also what the plan makes of it: which fault comes first, and one sentence about the player's own jump.
 */

const words = z.string().transform((s) => s.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240));
/** What Astra said about one try, as it comes from /api/look. */
export const Note = z.object({
  clear: z.boolean(), fix: words, cue: words,
  seen: words.optional().catch(undefined), better: z.enum(['first', 'yes', 'partly', 'no']).optional().catch(undefined),
});
export type Note = z.infer<typeof Note>;

const Jump = z.object({
  /** Distance or height in cm. Null when it was not measured. */
  cm: z.number().positive().max(500).nullable().catch(null),
  /** Only numbers the page itself would show. It leaves out what it does not trust. */
  numbers: z.partialRecord(z.enum(METRICS), z.number().finite().nullable()).catch({}),
  /** Null when Astra did not look. */
  note: Note.nullish().catch(null),
});
export const Saw = z.object({ exercise: z.enum(EXERCISES), jumps: z.array(Jump).min(1).max(3) });
export type Saw = z.infer<typeof Saw>;

/** Null for anything that is not a first look. Then the plan is written from the goal alone. */
export const readSaw = (v: unknown): Saw | null => Saw.safeParse(v).data ?? null;
export const bestCm = (saw: Saw | null) => saw?.jumps.reduce<number | null>((a, j) => (j.cm !== null && j.cm > (a ?? 0) ? Math.round(j.cm) : a), null) ?? null;

/** What costs a jump the most comes first: the same order as in astra.ts and know/facts.ts. */
const RANK: Partial<Record<Exercise, SkillId[]>> = {
  broadjump: ['arms', 'angle', 'legs', 'dip', 'landing'], highjump: ['arms', 'legs', 'dip', 'landing'],
  squat: ['squatDeep', 'squatSlow', 'squatSmooth', 'squatFast'], pushup: ['pushLine', 'pushDeep', 'pushSlow', 'pushSmooth', 'pushFast'],
};
export const rank = (e: Exercise, s: string) => { const i = RANK[e]?.indexOf(s as SkillId) ?? -1; return i < 0 ? 99 : i; };

/** Words in Astra's fix that tell which lesson is about it. The one named first in the sentence counts, because that is what falls short. */
const FAULTS: Partial<Record<Exercise, [RegExp, SkillId][]>> = {
  broadjump: [
    [/\b(arms?|hands?|swing|elbows?|fingertips)\b/i, 'arms'],
    [/\b(land(s|ing|ed)?|touch(es)? down|fall(ing)? back|steps? back|stumble)\b/i, 'landing'],
    [/\b(straight up|upwards?|upright|(go|goes|going|jump|jumps|travel|rise)( \w+)? up|up (more|rather|instead)|more up|not (far )?forward|instead of forward|too high|ceiling)\b/i, 'angle'],
    [/\b(dip|crouch|shallow|squat|hips back|at the bottom)\b/i, 'dip'],
    [/\b(push|(knees?|legs?|hips?)( \w+){0,4} (bent|straight)|toes leave)\b/i, 'legs']],
};
FAULTS.highjump = FAULTS.broadjump!.filter(([, s]) => s !== 'angle');
FAULTS.squat = [[/\b(low|lower|deep|deeper|depth|shallow|above|high)\b/i, 'squatDeep'], [/\b(drop|fast down|too quick)\b/i, 'squatSlow'], [/\bbounce\b/i, 'squatSmooth']];
FAULTS.pushup = [[/\b(hips?|sag|line|back|stomach)\b/i, 'pushLine'], [/\b(low|lower|deep|deeper|chest|elbows?|shallow)\b/i, 'pushDeep'], [/\b(drop|too quick)\b/i, 'pushSlow']];

/** The lesson that Astra's note asks for. Null when the film was not clear, or when it is about something we have no lesson for. */
export function faultIn(note: Note | null | undefined, exercise: Exercise): SkillId | null {
  if (!note?.clear) return null;
  const find = (text: string) => (FAULTS[exercise] ?? []).map(([re, s]) => ({ s, at: text.search(re) })).filter((f) => f.at >= 0).sort((a, b) => a.at - b.at).map((f) => f.s);
  // Advice alone, like "push with long arms", has to name one thing. A wrong lesson is worse than none.
  const said = shortfall(note), all = find(note.fix);
  return (said && find(said)[0]) || (all.length === 1 ? all[0]! : null);
}

const firstPart = (fix: string) => fix.split(/(?<=[a-z])[.!;](?:\s|$)|,? so\b|, but\b/i)[0]!.trim();
/** What fell short, to go after "In your first jump": "your hands stop at your face". Null when Astra did not say it to "you". */
export function shortfall(note: Note | null | undefined): string | null {
  const s = note?.clear ? firstPart(note.fix) : '';
  return /^you(r|'re)?\b/i.test(s) && s.length >= 12 && s.length <= 130 ? s[0]!.toLowerCase() + s.slice(1) : null;
}

const met = (r: { is: Rule['is'] }, v: number, limit: number) => (r.is === 'atMost' ? v <= limit : v >= limit);
const WHICH = ['first', 'second', 'third'], thing = (e: Exercise) => (e === 'broadjump' || e === 'highjump' ? 'jump' : e === 'pushup' ? 'push-up' : e);

export interface Seen { /** 0 is best to fix first. Null when it was fine or nobody saw it. */ order: number | null; fine: boolean; because: string | null }
/** What the first look says about one skill, for a lesson that asks for `limit`. */
export function look(saw: Saw | null, exercise: Exercise, skill: SkillId, limit: number): Seen {
  if (saw?.exercise !== exercise) return { order: null, fine: false, because: null };
  const s = skillOf(skill), named = saw.jumps.map((j) => faultIn(j.note, exercise) === skill), first = named.indexOf(true), what = thing(exercise);
  const values = saw.jumps.map((j) => j.numbers[s.metric] ?? null), bad = values.map((v) => v !== null && !met(s, v, limit));
  if (first >= 0) {
    const said = saw.jumps.map((j, i) => (named[i] ? shortfall(j.note) : null)), i = said.findIndex(Boolean);
    // Astra saw it in more tries: more sure, so earlier.
    return { order: 10 - 3 * named.filter(Boolean).length + rank(exercise, skill) / 10, fine: false, because: i >= 0 ? `In your ${WHICH[i]} ${what} ${said[i]}.` : `Astra saw this in your ${WHICH[first]} ${what}.` };
  }
  const known = values.filter((v) => v !== null).length, misses = bad.filter(Boolean).length;
  if (!known || (s.exercise ?? exercise) !== exercise) return { order: null, fine: false, because: null };
  if (misses * 2 <= known) return { order: null, fine: true, because: `Your ${WHICH[bad.indexOf(false)]} ${what} had this already. Now make it a habit.` };
  const i = bad.indexOf(true), v = values[i]!, seen = WORDS[skill].seen;
  return { order: 20 - Math.min(9, Math.abs(v - limit) / Math.abs(s.hard - s.easy)), fine: false, because: seen ? `In your ${WHICH[i]} ${what} ${seen(Math.round(v), limit)}.` : null };
}

/** The order a coach would defend: what Astra saw go wrong, then what our numbers miss, then what the plan had, and at the end what was fine already. */
export function inOrder(saw: Saw | null, exercise: Exercise, skills: SkillId[], allowed: SkillId[], limitOf: (s: SkillId) => number): SkillId[] {
  if (saw?.exercise !== exercise) return skills;
  const at = new Map(allowed.map((s) => [s, look(saw, exercise, s, limitOf(s))]));
  const clash = (s: SkillId, t: SkillId) => s !== t && skillOf(s).metric === skillOf(t).metric && skillOf(s).is !== skillOf(t).is && skillOf(s).exercise === skillOf(t).exercise;
  const faults = allowed.filter((s) => at.get(s)!.order !== null && rank(exercise, s) < 99).sort((a, b) => at.get(a)!.order! - at.get(b)!.order!);
  const all = [...faults, ...skills.filter((s) => !faults.includes(s) && !faults.some((f) => clash(f, s)))].slice(0, 5);
  const key = (s: SkillId) => at.get(s)?.order ?? (at.get(s)?.fine ? 40 : 30);
  const sorted = all.map((s, i) => ({ s, i })).sort((a, b) => key(a.s) - key(b.s) || a.i - b.i).map(({ s }) => s);
  // What is fine already may go, as long as three stay.
  while (sorted.length > 3 && at.get(sorted.at(-1)!)?.fine) sorted.pop();
  return sorted;
}

const LEAP = (e: Exercise) => e === 'broadjump' || e === 'highjump';
export const show = (cm: number, e: Exercise) => (e === 'broadjump' ? `${(cm / 100).toFixed(2)} m` : `${Math.round(cm)} cm`);
/** What the player wrote about size: how much more, or how much in all. In cm. */
function asked(goal: string): { more?: number; to?: number } {
  const m = /(\d+(?:[.,]\d+)?)\s*(cm|centimet\w*|m|met(?:er|re)s?|in|inch(?:es)?|"|ft|feet|foot)(?![a-z])/i.exec(goal);
  if (!m) return {};
  const n = Number(m[1]!.replace(',', '.')), u = m[2]!.toLowerCase(), cm = Math.round(n * (/^c/.test(u) ? 1 : /^m/.test(u) ? 100 : /^f/.test(u) ? 30.48 : 2.54));
  if (cm < 1 || cm > 400) return {};
  const before = goal.slice(0, m.index), after = goal.slice(m.index + m[0].length);
  return /\b(add|gain|another|extra|by|plus|improve)\b[^\d]*$|\+\s*$/i.test(before) || /^\s*(more|further|farther|higher|longer|extra|to my|on my|onto my)\b/i.test(after) ? { more: cm } : { to: cm };
}
/** Where the player wants to get to. Null when the goal has no size, or it was reached in the first look. */
export function aim(goal: string, exercise: Exercise, first: number | null): number | null {
  if (!LEAP(exercise)) return null;
  const { more, to } = asked(goal), cm = to ?? (more && first ? first + more : null);
  return cm && cm > (first ?? 0) ? cm : null;
}
/** "From 2.03 m to 2.13 m": the first number is measured, the second one comes from the player's words. No other number gets in. */
export function goalLine(goal: string, exercise: Exercise, first: number | null, reps: number): string {
  if (!LEAP(exercise)) return `${reps} good ${exercise === 'pushup' ? 'push-ups' : 'squats'} in one set`;
  const to = aim(goal, exercise, first), { more } = asked(goal), further = exercise === 'broadjump' ? 'further' : 'higher';
  if (first) return to ? `From ${show(first, exercise)} to ${show(to, exercise)}` : `${further[0]!.toUpperCase()}${further.slice(1)} than ${show(first, exercise)}`;
  return more ? `${more} cm ${further} than your first jump` : to ? `To ${show(to, exercise)}` : `${further[0]!.toUpperCase()}${further.slice(1)} than your first jump`;
}
export const known = (s: string): s is SkillId => Object.hasOwn(SKILLS, s);
