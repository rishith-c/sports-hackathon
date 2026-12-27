import { z } from 'zod';
import { type GameSpec, type GameState, isHit, isJump, type Rep, type Rule } from '../contract';
import { LESSONS, type Lesson } from './lessons';
import { dayOf, daysBetween, DaysLog, type Entry, FIXED_STARS, nextTraining, plusDays, testOf, withEntry } from './schedule';

export { dayOf };

/** XP to earn in a day. */
export const DAILY_GOAL = 30;
/** XP for repeating a finished lesson without beating it, at most once a day for each lesson. */
export const PRACTICE_XP = 5;
/** Most XP a game made from the player's own goal can give in a day. */
export const OWN_GOAL_XP = 20;
/** On a plan of days, on top: for every measured try, the first time that lesson is played on a day, and once for each thing that got fixed. */
export const TRY_XP = 2, FIXED_XP = 25;
const OWN_GOAL = 'own-goal';

const count = z.number().int().nonnegative();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const Record_ = z.object({ stars: count.max(3), best: z.number().nonnegative(), xp: count, times: count, lastDay: Day });
const Saved = z.object({
  version: z.literal(1),
  xp: count,
  streak: count,
  bestStreak: count,
  /** Last day that counted for the streak. */
  lastDay: Day,
  /** The day `todayXp` belongs to. */
  xpDay: Day,
  todayXp: count,
  lessons: z.record(z.string(), Record_),
  /** Lessons the player left without a star. The next one is open all the same. */
  skipped: z.array(z.string()).optional(),
  /** The 14 days, see days.ts. When only this part is broken, the rest still opens. */
  days: DaysLog.optional().catch(undefined),
});
export type Progress = z.infer<typeof Saved>;
export type LessonRecord = z.infer<typeof Record_>;
export type Stars = 0 | 1 | 2 | 3;
export type LessonStatus = 'locked' | 'open' | 'done';

export interface Earned {
  /** False when the player stopped before the end. Then nothing below was earned. */
  finished: boolean;
  /** False when no sensor saw any of the rules. Say so on screen, and do not call it a bad result. */
  measured: boolean;
  /** Share of the measured points that were won, 0 to 1. Null when nothing was measured. */
  quality: number | null;
  stars: Stars;
  newBest: boolean;
  xp: number;
  level: number;
  leveledUp: boolean;
  streak: number;
  /** True for the first lesson that counts today. */
  streakGrew: boolean;
  /** True when this lesson is the one that reached today's goal. */
  dailyGoalReached: boolean;
  /** Id of the lesson that just opened. */
  unlocked: string | null;
}

export const newProgress = (): Progress => ({ version: 1, xp: 0, streak: 0, bestStreak: 0, lastDay: null, xpDay: null, todayXp: 0, lessons: {} });

export function levelOf(xp: number): { level: number; into: number; needed: number } {
  let level = 1, into = Math.max(0, xp), needed = 40;
  while (into >= needed) { into -= needed; level++; needed += 20; }
  return { level, into, needed };
}

/** The last day on which training still keeps the streak: tomorrow, or the next training day of the plan. One day later is still fine once in 7 days. */
function due(p: Progress): { day: string; free: boolean } | null {
  if (p.lastDay === null) return null;
  const plain = plusDays(p.lastDay, 1), planned = p.days && nextTraining(p.days, p.lastDay), day = planned && planned > plain ? planned : plain;
  return { day, free: !!p.days && (p.days.free === null || daysBetween(p.days.free, day) >= 7) };
}

/** The streak to show now. It is 0 once a whole day was missed. Planned rest days are not missed. */
export function streakOn(p: Progress, now: Date): { days: number; doneToday: boolean } {
  const today = dayOf(now), by = due(p), late = by ? daysBetween(by.day, today) : Infinity;
  return { days: late <= (by?.free ? 1 : 0) ? p.streak : 0, doneToday: p.lastDay !== null && p.lastDay >= today };
}

export function todayOn(p: Progress, now: Date): { xp: number; goal: number; reached: boolean } {
  const xp = p.xpDay === dayOf(now) ? p.todayXp : 0;
  return { xp, goal: DAILY_GOAL, reached: xp >= DAILY_GOAL };
}

export const starsFor = (p: Progress, id: string): Stars => (p.lessons[id]?.stars ?? 0) as Stars;

const passed = (p: Progress, id: string) => starsFor(p, id) > 0 || !!p.skipped?.includes(id);

/** Leaves this lesson behind: nothing is earned, and the next one opens. */
export function passOver(p: Progress, id: string, now = new Date()): Progress {
  const next = logged(p, id, { good: 0, tries: 0, cm: null }, 0, now);
  return passed(p, id) ? next : { ...next, skipped: [...(p.skipped ?? []), id] };
}

interface Tried { good: number; tries: number; cm: number | null }
/** Writes a finished lesson into the plan of days. The same progress when there is no plan, or the lesson is not on it. */
function logged(p: Progress, id: string, t: Tried, stars: Stars, now: Date): Progress {
  const { days } = p, lesson = days?.lessons.find((l) => l.id === id);
  if (!days || !lesson) return p;
  const entry: Entry = { day: dayOf(now), key: lesson === testOf(days) ? 'test' : lesson.key, stars, ...t };
  return { ...p, days: withEntry(days, entry) };
}

/** A lesson opens when every required lesson before it has at least one star, or was skipped. */
export function statusOf(p: Progress, id: string, lessons: Lesson[] = LESSONS): LessonStatus {
  const at = lessons.findIndex((l) => l.id === id);
  if (at < 0) return 'locked';
  if (starsFor(p, id) > 0) return 'done';
  // On a plan of days the plan says what comes next, not the order of the list.
  if (p.days?.lessons.some((l) => l.id === id)) return 'open';
  return lessons.slice(0, at).every((l) => l.optional || passed(p, l.id)) ? 'open' : 'locked';
}

/** The lesson to point the player at: the first required one that is not done, and skipped ones last. Null when the path is finished. */
export function currentLesson(p: Progress, lessons: Lesson[] = LESSONS): Lesson | null {
  return lessons.find((l) => !l.optional && !passed(p, l.id)) ?? lessons.find((l) => !l.optional && starsFor(p, l.id) === 0) ?? null;
}

import { faults, kept as near } from './clear';

const met = (rule: Rule, value: number) => (rule.is === 'atMost' ? value <= rule.value : value >= rule.value);

/**
 * Adds up the points won and the points that could be measured. A value no sensor saw counts in neither. A jump or a hit wins the points
 * of each rule it keeps. Every other repetition counts as done, and wins its points only when it was clean: no clear fault, and no flaw
 * that its counter saw. A counter that sees no angle, as from the front, judges the whole repetition itself: `flaw` is null for a clean one.
 */
export function judge(spec: GameSpec, reps: Rep[]): Judged {
  let won = 0, seen = 0;
  const parts = isJump(spec.exercise) || isHit(spec.exercise), planned = spec.sets * spec.repsPerSet * spec.rules.reduce((a, r) => a + r.points, 0);
  for (const rep of reps.slice(0, spec.sets * spec.repsPerSet)) {
    const read = spec.rules.filter((r) => Number.isFinite(rep[r.metric] ?? NaN)), kept = read.filter((r) => (parts ? met : near)(r, rep[r.metric]!)), sum = (rules: Rule[]) => rules.reduce((a, r) => a + r.points, 0);
    if (rep.flaw !== undefined && !read.length) { seen += sum(spec.rules); if (rep.flaw === null) won += sum(spec.rules); continue; }
    seen += sum(read);
    if (parts || (!rep.flaw && !faults(spec.rules, rep).length)) won += sum(kept);
  }
  const judged = score(won, seen, planned);
  // "Jump at all" is no form: such a game gives its XP and keeps the streak, and wins no stars.
  return spec.rules.some((r) => r.is === 'atMost' || r.value > 1) ? judged : { ...judged, quality: null, stars: 0 };
}

export interface Judged { quality: number | null; stars: Stars; /** Points won out of all that were planned. It decides the XP. */ share: number }

function score(won: number, seen: number, planned: number): Judged {
  const quality = seen > 0 ? won / seen : null;
  let stars: Stars = 0;
  if (quality !== null) stars = quality >= 0.9 ? 3 : quality >= 0.7 ? 2 : quality >= 0.5 ? 1 : 0;
  // Two good reps out of ten seen is too little to call it mastered.
  if (stars > 1 && seen < planned / 2) stars = 1;
  return { quality, stars, share: planned > 0 ? Math.min(1, won / planned) : 0 };
}

export function finishLesson(p: Progress, lesson: Lesson, state: GameState, reps: Rep[], now: Date): { progress: Progress; earned: Earned } {
  return settle(p, lesson.id, lesson.xp, judge(lesson.spec, reps), state.phase === 'done', state.score, now, lesson, LESSONS, triedIn(lesson.spec, reps));
}

/** Tries with at least one measured rule, how many of them met every rule that was measured, and the best jump. */
function triedIn(spec: GameSpec, reps: Rep[]): Tried {
  const seen = reps.slice(0, spec.sets * spec.repsPerSet).map((rep) => [...spec.rules.flatMap((r) => { const v = rep[r.metric]; return v == null || !Number.isFinite(v) ? [] : [met(r, v)]; }), ...(rep.flaw === undefined ? [] : [!rep.flaw])]).filter((x) => x.length);
  const cm = Math.max(0, ...reps.map((r) => (spec.exercise === 'broadjump' ? r.distanceCm : spec.exercise === 'highjump' ? r.heightCm : 0) ?? 0));
  return { good: seen.filter((x) => x.every(Boolean)).length, tries: seen.length, cm: cm > 0 ? Math.round(cm) : null };
}

/**
 * A lesson graded from a film. `points` has one number for each attempt: what it won and what could be seen, out of 100.
 * `path` is the path this lesson is on. Without a path it is a free check: it gives XP once a day and unlocks nothing.
 */
export function finishGraded(p: Progress, lesson: Pick<Lesson, 'id' | 'xp' | 'optional'>, points: { won: number; seen: number }[], planned: number, now: Date, path: Lesson[] | null): { progress: Progress; earned: Earned } {
  const best = [...points].sort((a, b) => b.won - a.won).slice(0, planned), sum = (k: 'won' | 'seen') => best.reduce((a, x) => a + x[k], 0);
  const judged = score(sum('won'), sum('seen'), planned * 100);
  return settle(p, lesson.id, lesson.xp, judged, points.length > 0, Math.round((judged.quality ?? 0) * 100), now, path ? lesson : null, path ?? [], { good: best.filter((x) => x.seen > 0 && x.won >= x.seen).length, tries: best.filter((x) => x.seen > 0).length, cm: null });
}

/** The same for a game the AI made from the player's own goal. It gives XP and keeps the streak, but unlocks nothing. */
export function finishOwnGoal(p: Progress, spec: GameSpec, state: GameState, reps: Rep[], now: Date): { progress: Progress; earned: Earned } {
  return settle(p, OWN_GOAL, OWN_GOAL_XP, judge(spec, reps), state.phase === 'done', state.score, now, null, []);
}

function settle(p: Progress, id: string, most: number, { quality, stars, share }: Judged, finished: boolean, points: number, now: Date, lesson: Pick<Lesson, 'optional'> | null, path: Lesson[], tried: Tried = { good: 0, tries: 0, cm: null }): { progress: Progress; earned: Earned } {
  const today = dayOf(now), before = levelOf(p.xp).level, measured = quality !== null || share > 0;
  if (!finished || !measured) {
    return {
      progress: p,
      earned: { finished, measured, quality, stars: 0, newBest: false, xp: 0, level: before, leveledUp: false, streak: streakOn(p, now).days, streakGrew: false, dailyGoalReached: false, unlocked: null },
    };
  }

  const old: LessonRecord = p.lessons[id] ?? { stars: 0, best: 0, xp: 0, times: 0, lastDay: null };
  // Each own goal is a new game, so it starts over every day. A lesson only pays for beating your best.
  const paid = !lesson && old.lastDay !== today ? 0 : old.xp;
  const worth = Math.round(most * Math.min(1, share));
  let xp = Math.max(0, worth - paid);
  if (lesson && xp < PRACTICE_XP && old.stars > 0 && stars > 0 && old.lastDay !== today) xp = PRACTICE_XP;

  const inPlan = logged(p, id, tried, stars, now), onPlan = inPlan !== p;
  if (onPlan) {
    if (old.lastDay !== today) xp += TRY_XP * tried.tries;
    // Paid once for each thing, however often it comes and goes.
    const key = inPlan.days!.log.at(-1)!.key;
    if (key !== 'test' && stars >= FIXED_STARS && !p.days!.log.some((e) => e.key === key && e.stars >= FIXED_STARS)) xp += FIXED_XP;
  }

  const gap = p.lastDay === null ? Infinity : daysBetween(p.lastDay, today), by = due(p), late = by ? daysBetween(by.day, today) : Infinity;
  const alive = late <= (by?.free ? 1 : 0);
  // A clock that was set back must not break or grow the streak. Nor does practice on a day the plan left free.
  const streakGrew = gap > 0 && late >= 0, streak = !streakGrew ? p.streak : alive ? p.streak + 1 : 1;
  const result = Number.isFinite(points) ? Math.max(0, points) : 0;
  const had = todayOn(p, now), after = p.xp + xp;

  const progress: Progress = {
    ...inPlan, ...(inPlan.days && alive && late === 1 ? { days: { ...inPlan.days, free: by!.day } } : {}),
    xp: after,
    streak, bestStreak: Math.max(p.bestStreak, streak), lastDay: gap > 0 ? today : p.lastDay,
    xpDay: today, todayXp: had.xp + xp,
    lessons: {
      ...p.lessons,
      [id]: { stars: Math.max(old.stars, stars), best: Math.max(old.best, result), xp: Math.max(paid, worth), times: old.times + 1, lastDay: today },
    },
  };

  let unlocked: string | null = null;
  if (lesson && !lesson.optional && old.stars === 0 && stars > 0) {
    unlocked = path.find((l) => !l.optional && statusOf(p, l.id, path) === 'locked' && statusOf(progress, l.id, path) === 'open')?.id ?? null;
  }
  const { level } = levelOf(after);
  return {
    progress,
    earned: {
      finished, measured, quality, stars, newBest: old.times > 0 && result > old.best, xp, level, leveledUp: level > before,
      streak, streakGrew, dailyGoalReached: !had.reached && had.xp + xp >= DAILY_GOAL, unlocked,
    },
  };
}

/** Reads saved progress back from text. Starts fresh when there is none, or when it is broken or from another version. */
export function readProgress(text: string | null | undefined): Progress {
  try {
    const found = Saved.safeParse(JSON.parse(text ?? 'null'));
    return found.success ? found.data : newProgress();
  } catch { return newProgress(); }
}
