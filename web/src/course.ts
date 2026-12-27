import { z } from 'zod';
import type { JumpClip } from './contract';
import { GoalPath } from '../server/goal/path';
import { dayOf, type Unit } from './learn';
import { jumpCm } from './screens/stats';

/** What the player is working on, kept in this browser: their own path, and every jump that was measured. */
const Kind = z.enum(['broadjump', 'highjump']);
const Mark = z.object({ day: z.string(), exercise: Kind, cm: z.number().positive(), error: z.number().nonnegative().nullable() });
const Course = z.object({ version: z.literal(1), path: GoalPath.nullable().catch(null), marks: z.array(Mark).catch([]) });
export type Mark = z.infer<typeof Mark>;
export type Course = z.infer<typeof Course>;
type Kind = Mark['exercise'];

const KEY = 'somatic.course', KEEP = 300;
export const newCourse = (): Course => ({ version: 1, path: null, marks: [] });
export function loadCourse(store?: Pick<Storage, 'getItem'>): Course {
  // The place for an AirPod on the foot was called ankle until 27 December. A path saved before that keeps working.
  try { return Course.catch(newCourse()).parse(JSON.parse(((store ?? localStorage).getItem(KEY) ?? 'null').replace(/"(place|airpods)":"ankle"/g, '"$1":"foot"'))); } catch { return newCourse(); }
}
export function saveCourse(c: Course, store?: Pick<Storage, 'setItem'>): boolean {
  try { (store ?? localStorage).setItem(KEY, JSON.stringify(c)); return true; } catch { return false; }
}

/** A ready-made unit that the player asked for, by its id. The course only keeps a path that was written. Null forgets it. */
const UNIT = 'somatic.unit';
export function loadUnit(units: Unit[], store?: Pick<Storage, 'getItem'>): Unit | null {
  try { const id = (store ?? localStorage).getItem(UNIT); return units.find((u) => u.id === id) ?? null; } catch { return null; }
}
export function saveUnit(unit: Unit | null, store?: Pick<Storage, 'setItem'>): void {
  try { (store ?? localStorage).setItem(UNIT, unit?.id ?? ''); } catch { /* Then it is only for now. */ }
}

/** The course with one more measured jump. The same course when the camera measured nothing, or only roughly, because he jumped at an angle. */
export function withJump(c: Course, clip: JumpClip, now: Date): Course {
  const cm = jumpCm(clip.exercise, clip.rep), far = clip.exercise === 'broadjump';
  if (cm === null || cm <= 0 || (far && (clip.distanceErrorCm ?? 0) > cm / 4)) return c;
  // The first jump of each kind always stays: progress is counted from it.
  const all = [...c.marks, { day: dayOf(now), exercise: clip.exercise as Kind, cm: Math.round(cm), error: (far ? clip.distanceErrorCm : clip.heightError) ?? null }];
  const first = Kind.options.map((k) => all.findIndex((m) => m.exercise === k));
  return { ...c, marks: all.filter((_, i) => i >= all.length - KEEP || first.includes(i)) };
}

/** The distance the player's own words ask for: "add 10 cm", "2 m", "jump 230 cm". Null when they name none. */
export function wanted(goal: string, from: number): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(cm|centim\w*|m\b|met(?:er|re)s?|in\b|inch(?:es)?|ft\b|feet|foot)/i.exec(goal);
  if (!m) return null;
  const unit = m[2].toLowerCase(), size = unit.startsWith('c') ? 1 : unit.startsWith('i') ? 2.54 : unit.startsWith('f') ? 30.48 : 100;
  const n = Number(m[1].replace(',', '.')) * size, more = /\b(add|gain|more|extra|further|farther|higher|plus|improve|increase|another)\b|\+/i.test(goal);
  // "Jump 2 m further" adds. "Jump further than 2 m" names a place.
  const to = more && !/\b(than|to|past|over|beyond)\s+[\d.,]+/i.test(goal) ? from + n : n;
  return to > from * 0.5 && to < from * 2 ? Math.round(to) : null;
}

export interface Climb {
  exercise: Kind;
  /** Centimetres: the first jump ever measured, the best one, and where it is going. */
  first: number; best: number; to: number;
  /** How far along from the first jump to the goal, 0 to 1. */
  part: number; reached: boolean;
  /** True when the player named the number. If not, it is only the next round mark. */
  own: boolean;
  /** Jumps measured so far, and the best of each day, oldest first. */
  count: number; days: { day: string; cm: number }[];
}

/** Where the player stands with this kind of jump. Null before the first measured one. */
export function climb(c: Course, exercise: Kind): Climb | null {
  const mine = c.marks.filter((m) => m.exercise === exercise);
  if (!mine.length) return null;
  const first = mine[0].cm, best = Math.max(...mine.map((m) => m.cm)), step = exercise === 'broadjump' ? 10 : 5;
  const asked = c.path?.exercise === exercise ? wanted(c.path.goal, first) : null, own = asked !== null && asked > first;
  const to = own ? asked : (Math.floor(best / step) + 1) * step, from = own ? first : to - step;
  const days = new Map<string, number>();
  for (const m of mine) days.set(m.day, Math.max(days.get(m.day) ?? 0, m.cm));
  return { exercise, first, best, to, own, part: Math.min(1, Math.max(0, (best - from) / (to - from))), reached: best >= to, count: mine.length, days: [...days].map(([day, cm]) => ({ day, cm })) };
}
