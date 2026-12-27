import { z } from 'zod';

/**
 * The 14 days, without any words: which day is what, what it is about, and when. Everything is worked out again from a short log
 * of what was really done, so the days after today change with every result. The words are in days.ts.
 */

const count = z.number().int().nonnegative(), Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Entry = z.object({
  day: Day,
  /** The skill it trained (or the lesson's id when it has none), 'test' for the last lesson of the path, 'warmup' for a drill. */
  key: z.string(),
  /** Tries the camera or the AirPods measured, and how many of them met every target. No tries: a warm-up, or nothing could be measured. */
  good: count, tries: count, stars: count.max(3),
  /** Best distance or height, for jumps. */
  cm: z.number().positive().nullable(),
});
export type Entry = z.infer<typeof Entry>;
const Focus = z.object({
  key: z.string(), lesson: z.string(),
  /** new: next on the list. stays: missed last time, another form. easy: the same at half power. again: worked once. hold: fixed, does it last? */
  why: z.enum(['new', 'stays', 'easy', 'again', 'hold']),
  /** Misses in a row before this day. */
  misses: count,
});
export type Focus = z.infer<typeof Focus>;
export type Why = Focus['why'];
export const DaysLog = z.object({
  /** The path it was made from. */
  path: z.string(), start: Day,
  /** Its lessons without AirPods-only ones, most important first. The last one is the test. */
  lessons: z.array(z.object({ id: z.string(), key: z.string(), /** Fine on a day without full power. */ light: z.boolean() })).min(1),
  /** The first look was measured, so day 1 has its test already. */
  first: z.boolean(),
  log: z.array(Entry),
  /** What each begun day is about, by its number. The path may get new lessons on the way, and a day that was begun keeps its own. */
  about: z.record(z.string(), Focus.nullable()),
  /** The day the last free miss was used on. */
  free: Day.nullable(),
  madeUp: z.boolean().optional(),
});
export type DaysLog = z.infer<typeof DaysLog>;

const two = (n: number) => String(n).padStart(2, '0');
/** The calendar day where the player is, such as 2026-12-27. */
export const dayOf = (d: Date) => `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Whole days from one day to another. Counted in UTC, so a 23 or 25 hour day is still one day. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type DayKind = 'test' | 'train' | 'light' | 'rest';
/**
 * Full power on days 1, 4, 7, 11 and 14: every third or fourth day. The study that made boys jump further had two days a week, and
 * another one found four sessions too few, so there are five. Light days are the two a week that beginners squatted in a third one.
 * Where exactly the light and the free days stand is our own choice.
 */
export const KINDS: DayKind[] = ['test', 'light', 'rest', 'train', 'rest', 'light', 'test', 'rest', 'light', 'rest', 'train', 'light', 'rest', 'test'];

export interface Slot { kind: 'warmup' | 'lesson' | 'tries' | 'test'; key: string; lesson: string | null; done: Entry | null }
export interface Planned {
  n: number; kind: DayKind; date: string; state: 'done' | 'today' | 'ahead';
  focus: Focus | null; slots: Slot[];
  /** How many days later than planned. */
  late: number;
  /** How the topic before this one went. Null on the first day, `last` null when it is still ahead. */
  before: { key: string; last: Entry | null; misses: number } | null;
  /** What was measured or is planned before this day, in order. */
  taught: string[];
}

interface Skill { times: number; misses: number; fixed: boolean; last: Entry | null }
/** Two stars, which is 7 of 10 points or better, counts as fixed. */
export const FIXED_STARS = 2;
/** After so many misses in a row something else comes first. */
const ENOUGH = 3;

function learn(s: Skill | undefined, e: Entry | null): Skill {
  const old = s ?? { times: 0, misses: 0, fixed: false, last: null };
  // Planned, or nothing could be measured: it had its turn, and that says nothing about the player.
  if (!e?.tries) return { ...old, times: old.times + 1, misses: 0, last: e };
  const missed = e.stars === 0;
  return { times: old.times + 1, misses: missed ? old.misses + 1 : 0, fixed: e.stars >= FIXED_STARS || (old.fixed && !missed), last: e };
}

/** The skills that are fixed, with the try that showed it, oldest first. */
export function fixedIn(log: Entry[]): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const e of log) if (e.key !== 'test' && e.key !== 'warmup' && e.tries) {
    if (e.stars === 0) out.delete(e.key); else if (e.stars >= FIXED_STARS && !out.has(e.key)) out.set(e.key, e);
  }
  return out;
}

export const testOf = (d: DaysLog) => d.lessons.at(-1)!;

function pick(d: DaysLog, kind: DayKind, known: Map<string, Skill>, last: string | null): Focus | null {
  const test = testOf(d), teach = d.lessons.length > 1 ? d.lessons.filter((l) => l !== test) : d.lessons;
  const keys = [...new Set(teach.map((l) => l.key))], light = new Set(teach.filter((l) => l.light).map((l) => l.key));
  const of = (k: string) => known.get(k), fits = (k: string) => light.has(k) === (kind === 'light');
  const go = (key: string, why: Why): Focus => {
    const all = teach.filter((l) => l.key === key), s = of(key);
    // The second lesson about the same thing is harder, so it waits until the first one worked.
    return { key, why, misses: s?.misses ?? 0, lesson: (why === 'hold' || (why === 'again' && !s?.misses) ? all[1] ?? all[0] : all[0]).id };
  };
  const s = last === null ? undefined : of(last);
  if (last && s && s.misses > 0 && s.misses < ENOUGH) return go(last, 'stays');
  const fresh = keys.filter((k) => !of(k)), open = keys.filter((k) => of(k) && !of(k)!.fixed).sort((a, b) => of(a)!.times - of(b)!.times);
  const next = fresh.find(fits);
  if (next) return go(next, 'new');
  if (kind === 'light' && last && open.includes(last) && !s!.misses) return go(last, 'easy');
  if (fresh[0]) return go(fresh[0], 'new');
  const back = open.find(fits) ?? open[0];
  if (back) return go(back, 'again');
  return go([...keys].sort((a, b) => of(a)!.times - of(b)!.times)[0], 'hold');
}

function slotsFor(d: DaysLog, n: number, kind: DayKind, focus: Focus | null): Slot[] {
  const test = testOf(d).id, slot = (k: Slot['kind'], key: string, lesson: string | null): Slot => ({ kind: k, key, lesson, done: null });
  const warm = slot('warmup', 'warmup', null), lesson = focus && slot('lesson', focus.key, focus.lesson);
  if (kind === 'rest') return [];
  if (kind === 'light') return [warm, lesson!];
  if (kind === 'train') return [warm, lesson!, slot('tries', 'test', test)];
  if (n === KINDS.length) return [warm, slot('test', 'test', test)];
  return n === 1 && d.first ? [slot('test', 'test', test), warm, lesson!] : [warm, slot('test', 'test', test), lesson!];
}

/** All 14 days as they stand on `today`. A training day waits until it is done, and everything after it moves along. */
export function replay(d: DaysLog, today: string): Planned[] {
  const log = [...d.log].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)), known = new Map<string, Skill>();
  const out: Planned[] = [], taught: string[] = [];
  let fed = 0, from = 0, prev = plusDays(d.start, -1), pending = false, last: string | null = null;
  const feed = (e: Entry) => { if (e.key !== 'test' && e.key !== 'warmup') { known.set(e.key, learn(known.get(e.key), e)); last = e.key; if (!taught.includes(e.key)) taught.push(e.key); } };
  KINDS.forEach((kind, i) => {
    const n = i + 1, due = plusDays(prev, 1);
    if (kind === 'rest') {
      const state = pending || due > today ? 'ahead' : due === today ? 'today' : 'done';
      out.push({ n, kind, date: due, state, focus: null, slots: [], late: 0, before: null, taught: [...taught] });
      if (state !== 'done') pending = true;
      prev = due;
      return;
    }
    // Only what was done before the day began decides what the day is about, so its steps stand still while the player does them.
    while (!pending && fed < log.length && log[fed].day < due) feed(log[fed++]);
    const before = last === null ? null : { key: last, last: known.get(last)!.last, misses: known.get(last)!.misses };
    const focus = n === KINDS.length ? null : d.about[n] ?? pick(d, kind, known, last), slots = slotsFor(d, n, kind, focus);
    const day: Planned = { n, kind, date: due, state: 'ahead', focus, slots, late: 0, before, taught: [...taught] };
    if (n === 1 && d.first) slots[0].done = log.find((e) => e.key === 'test' && e.day === d.start) ?? { day: d.start, key: 'test', good: 0, tries: 0, stars: 0, cm: null };
    if (!pending) {
      let ended = '';
      for (from = Math.max(from, fed); from < log.length && (log[from].day <= ended || slots.some((s) => !s.done)); from++) {
        const e = log[from], open = slots.find((s) => !s.done && s.key === e.key);
        // Played again on the same day: the better one stands, and a measured one before one that was not.
        const again = open ? undefined : slots.find((s) => s.key === e.key && e.tries && (!s.done!.tries || e.good > s.done!.good));
        if (open || again) (open ?? again)!.done = e;
        if (!ended && slots.every((s) => s.done)) ended = e.day;
      }
      if (slots.every((s) => s.done)) {
        day.state = 'done';
        day.date = slots.map((s) => s.done!.day).reduce((a, b) => (a > b ? a : b), due);
      } else {
        pending = true;
        day.state = due <= today ? 'today' : 'ahead';
        day.date = due > today ? due : today;
        while (fed < log.length) feed(log[fed++]);
      }
      day.late = Math.max(0, daysBetween(due, day.date));
    }
    if (day.state !== 'done' && focus && !slots.find((s) => s.key === focus.key)?.done) {
      known.set(focus.key, learn(known.get(focus.key), null)); last = focus.key;
      if (!taught.includes(focus.key)) taught.push(focus.key);
    }
    out.push(day);
    prev = day.date;
  });
  return out;
}

/** The log with one more entry, and what today is about written down. */
export function withEntry(d: DaysLog, e: Entry): DaysLog {
  const at = replay(d, e.day).find((p) => p.state === 'today');
  return { ...d, log: [...d.log, e], about: at?.focus ? { ...d.about, [at.n]: at.focus } : d.about };
}

/** The day by which the next training is planned, seen from the evening of `day`. Null when the 14 days are over. */
export const nextTraining = (d: DaysLog, day: string) => replay({ ...d, log: d.log.filter((e) => e.day <= day) }, day).find((p) => p.kind !== 'rest' && p.date > day)?.date ?? null;
