import { type GoalPath, type PathLesson } from '../../server/goal/path';
import { savedPath } from '../../server/goal/saved';
import { aim, show } from '../../server/goal/saw';
import type { SkillId } from '../../server/goal/skills';
import { WORDS } from '../../server/goal/words';
import { type Exercise, isHit, isJump, type Rep } from '../contract';
import type { Mark } from '../course';
import type { Lesson, Unit } from './lessons';
import { dayOf, finishLesson, newProgress, type Progress, streakOn, todayOn } from './progress';
import { daysBetween, type DaysLog, FIXED_STARS, fixedIn, KINDS, type Planned, replay, type Slot, testOf, withEntry } from './schedule';

/**
 * The plan of 14 days in words: what each day is for, why it follows from the one before, the one next step, the three goals of
 * today, the levels and the badges. Pure: the path, the progress and the clock in, plain data out. schedule.ts decides which day is what.
 */

/** A path from a goal, or a ready-made unit. */
export type DaysPath = Unit & Partial<Omit<GoalPath, 'id' | 'title' | 'lessons'>>;
type AnyLesson = Lesson & Partial<Pick<PathLesson, 'skill' | 'because' | 'warmUp' | 'minutes' | 'easier'>>;

export interface Step {
  id: string; kind: Slot['kind']; name: string; because: string; how: string[];
  minutes: number;
  /** 0 is a drill nobody measures. */
  tries: number;
  /** The lesson to start. Null for a warm-up. */
  lesson: string | null;
  exercise: Exercise;
  done: boolean;
  /** Tries that met the target, once it is done and was measured. */
  good: number | null;
}
export interface PlanDay {
  n: number; date: string; kind: Planned['kind']; rest: boolean;
  name: string; purpose: string; because: string;
  state: Planned['state'];
  /** Best jump measured that day. */
  cm: number | null;
  minutes: number; steps: Step[];
}
export interface Goal { id: string; text: string; have: number; need: number; done: boolean }
export interface Today {
  day: PlanDay | null; step: Step | null; line: string; finished: boolean; tomorrow: PlanDay | null; goals: Goal[]; streak: number; xp: number;
}
export interface Level { n: number; name: string; how: string; reached: boolean }
export interface Badge { id: string; name: string; text: string; day: string }
export interface DayPlan {
  title: string; goal: string; goalLine: string | null; goalCm: number | null; firstCm: number | null; bestCm: number | null;
  /** What the first look showed: up to three lines under 48 characters, without a full stop. The lessons keep the whole sentence. */
  saw: string[];
  why: string; madeUp: boolean; days: PlanDay[]; today: Today; levels: Level[]; level: Level | null; badges: Badge[];
}

/** it: what we call it. goal: after "Three". can: what the body can do once it is fixed. saw: what was measured in the first look, and the aim. */
interface Words { it: string; goal: string; can: string; saw?: (v: number, to: number) => string }
const SAY: Partial<Record<SkillId, Words>> & Record<string, Words> = {
  arms: { it: 'the arm swing', goal: 'jumps with your hands behind you', can: 'Swings the whole arm',
    saw: (v, to) => `Your arms went back ${v}°, aim for ${to}°` },
  legs: { it: 'the push', goal: 'jumps with straight legs at take-off', can: 'Pushes until the legs are straight',
    saw: (v, to) => `Your legs straightened to ${v}°, aim for ${to}°` },
  landing: { it: 'the landing', goal: 'landings on soft knees', can: 'Lands on soft knees',
    saw: (v, to) => `You landed with knees at ${v}°, aim for ${to}°` },
  dip: { it: 'the dip', goal: 'jumps from a deep dip', can: 'Loads the legs before the jump',
    saw: (v, to) => `Your knees dipped to ${v}°, aim for ${to}°` },
  quickDip: { it: 'the short dip', goal: 'jumps from a short dip', can: 'Dips and goes at once' },
  angle: { it: 'the direction', goal: 'jumps out, not up', can: 'Jumps out, not up',
    saw: (v, to) => `You took off at ${v}°, aim for ${to}° or flatter` },
  jumpUp: { it: 'the lift', goal: 'jumps with some height', can: 'Gets off the floor first' },
  squatDeep: { it: 'the depth', goal: 'squats all the way down', can: 'Squats all the way down',
    saw: (v, to) => `Your knees bent to ${v}°, aim for ${to}°` },
  squatSlow: { it: 'the slow way down', goal: 'squats, slow on the way down', can: 'Controls the way down' },
  squatSmooth: { it: 'the smooth way up', goal: 'squats without a bounce', can: 'Stands up without a bounce' },
  squatFast: { it: 'the fast way up', goal: 'squats, fast on the way up', can: 'Stands up fast' },
  squatHigh: { it: 'the small bend', goal: 'small, easy squats', can: 'Squats small and easy' },
  pushLine: { it: 'the straight line', goal: 'push-ups in one straight line', can: 'Holds one straight line',
    saw: (v, to) => `Your hips left the line by ${v}°, aim for ${to}°` },
  pushDeep: { it: 'the depth', goal: 'push-ups all the way down', can: 'Goes all the way down',
    saw: (v, to) => `Your elbows bent to ${v}°, aim for ${to}°` },
  pushSlow: { it: 'the slow way down', goal: 'push-ups, slow on the way down', can: 'Controls the way down' },
  pushSmooth: { it: 'the smooth way up', goal: 'push-ups without a jerk', can: 'Comes up without a jerk' },
  pushFast: { it: 'the fast way up', goal: 'push-ups, fast on the way up', can: 'Pushes up fast' },
  pushHigh: { it: 'the small bend', goal: 'small, easy push-ups', can: 'Does small, easy push-ups' },
  'pickleball-soft': { it: 'the soft hand', goal: 'soft shots', can: 'Plays a soft shot' },
  'pickleball-same': { it: 'the same swing', goal: 'shots, all alike', can: 'Repeats the same shot' },
  'boxing-jab': { it: 'the straight jab', goal: 'jabs with a long arm', can: 'Reaches all the way out' },
  'boxing-guard': { it: 'the way back to guard', goal: 'punches with the hand home in time', can: 'Brings the hand home' },
  'boxing-fast': { it: 'the speed', goal: 'punches, less than a second apart', can: 'Punches without a pause' },
};
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const spell = (n: number) => NUMBER[n] ?? String(n), up = (s: string) => s[0].toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const LINE = 47;
/**
 * What the first look showed about a lesson, in one short line. Null when the lesson has another reason: the general one, or
 * something that came up in a later game. The sentences it reads are made by look() in server/goal/saw.ts.
 */
function shortSaw(l: AnyLesson, { it, saw }: Words): string | null {
  const because = l.because ?? '', topic = `Astra wants you to work on ${it}`;
  if (/^Your (first|second|third) \S+ had this already\b/.test(because)) return `${up(it)} was good already`;
  if (/^Astra saw this in your /.test(because)) return topic;
  let said = /^In your (?:first|second|third) \S+ (.+)\.$/.exec(because)?.[1];
  if (!said) return null;
  const [v, to] = [...said.matchAll(/(\d+)°/g)].map((m) => Number(m[1]));
  if (saw && to !== undefined && WORDS[l.skill as SkillId]?.seen?.(v, to) === said) return saw(v, to);
  // Astra's own words. When they are too long, the moment goes first, because the fault stays true without it. "Before" and "until" are part of the fault.
  while (said.length > LINE) {
    const cut: string = said.replace(/^(.{12,}) (?:(?:(?<!\b(?:as|same)\b[^,]{0,20})as|when|while) (?:you|your|the)|in the (?:dip|air)|on (?:the way|landing)|at take-?off)\b.*$/, '$1');
    if (cut === said) return topic;
    said = cut;
  }
  return up(said);
}

const usable = (path: DaysPath) => { const own = path.lessons.filter((l) => !l.optional); return (own.length ? own : path.lessons) as AnyLesson[]; };
const kindOf = (path: DaysPath): Exercise => path.exercise ?? path.lessons.at(-1)!.spec.exercise;
function digest(path: DaysPath): DaysLog['lessons'] {
  const main = kindOf(path);
  // Half power and squats do not ask for a full jump. In the other sports every lesson is light enough.
  return usable(path).map((l) => ({ id: l.id, key: l.skill ?? l.id, light: isJump(main) && (l.skill === 'landing' || l.spec.exercise !== main) }));
}
/** The best of the first look. It is the test of day 1, so nobody has to do it twice. */
const freshLog = (path: DaysPath, now: Date): DaysLog => ({ path: path.id, start: dayOf(now), lessons: digest(path), first: path.firstCm != null, log: [], about: {}, free: null });

/** Starts the 14 days of a path, or takes over what changed in its lessons. Call it whenever the path is set or changed. `again` starts over. */
export function startDays(p: Progress, path: DaysPath, now: Date, again = false): Progress {
  if (!path.lessons.length) return p;
  return { ...p, days: p.days?.path === path.id && !again ? { ...p.days, lessons: digest(path) } : freshLog(path, now) };
}

const logOf = (path: DaysPath, p: Progress, now: Date): DaysLog => (p.days?.path === path.id ? { ...p.days, lessons: digest(path) } : freshLog(path, now));

/** The warm-up is done. Nothing measures it, so it gives no XP. */
export function tickWarmUp(p: Progress, plan: DayPlan, now: Date): Progress {
  return p.days && plan.today.step?.kind === 'warmup' ? { ...p, days: withEntry(p.days, { day: dayOf(now), key: 'warmup', good: 0, tries: 0, stars: 0, cm: null }) } : p;
}

/** How much further b is than a, and whether that is more than both measurements can be off together. */
function gap(a: Mark, b: Mark): { cm: number; off: number | null; sure: boolean } {
  const cm = Math.round(b.cm - a.cm), off = a.error === null || b.error === null ? null : Math.ceil(Math.hypot(a.error, b.error));
  return { cm, off, sure: off !== null && cm > off };
}
const bestIn = (marks: Mark[]) => marks.reduce<Mark | null>((a, m) => (!a || m.cm > a.cm ? m : a), null);

export interface PersonalRecord { cm: number; past: number; /** More than the two measurements can be off. */ sure: boolean; text: string }
/** Set when the last measured jump is the longest so far. Null for the very first one: there was nothing to beat. */
export function recordOf(marks: Mark[], exercise: Mark['exercise']): PersonalRecord | null {
  const mine = marks.filter((m) => m.exercise === exercise), last = mine.at(-1), before = bestIn(mine.slice(0, -1));
  if (!last || !before || last.cm <= before.cm) return null;
  const g = gap(before, last), far = exercise === 'broadjump' ? 'furthest' : 'highest';
  return { cm: last.cm, past: g.cm, sure: g.sure, text: `${show(last.cm, exercise)}, your ${far} so far. ${g.sure ? `${g.cm} cm past your old best.` : `${g.cm} cm past your old best${g.off === null ? '' : `, and the two measurements can be ${g.off} cm off`}. Jump it again to be sure.`}` };
}

export function dayPlan(path: DaysPath, p: Progress, now: Date, marks: Mark[] = []): DayPlan {
  const d = logOf(path, p, now), main = kindOf(path), jump = isJump(main), today = dayOf(now), planned = replay(d, today);
  const lessons = usable(path), byId = (id: string | null) => lessons.find((l) => l.id === id) ?? null, test = byId(testOf(d).id)!;
  const say = (key: string): Words => {
    if (Object.hasOwn(SAY, key)) return SAY[key]!;
    const l = lessons.find((x) => (x.skill ?? x.id) === key), name = l?.title ?? 'this one';
    return { it: `“${name}”`, goal: `good tries at “${name}”`, can: l?.teaches ?? name };
  };
  const mine = marks.filter((m) => m.exercise === main), best = bestIn(mine), firstCm = path.firstCm ?? mine[0]?.cm ?? null, bestCm = Math.max(best?.cm ?? 0, firstCm ?? 0) || null;
  const goalCm = jump ? aim(path.goal ?? '', main, firstCm) : null, size = (cm: number) => show(cm, main);
  const cmOn = (day: string) => bestIn(mine.filter((m) => m.day === day))?.cm ?? (Math.max(0, ...d.log.filter((e) => e.day === day).map((e) => e.cm ?? 0)) || null);

  /** How the topic before this one went. */
  const went = (b: Planned['before']): string | null => {
    if (!b) return null;
    const { it } = say(b.key), e = b.last;
    if (!e) return null;
    if (!e.tries) return `Nothing could be measured for ${it}, so it comes back later.`;
    if (e.stars >= FIXED_STARS) return `${up(it)} works now, ${e.good} of ${e.tries}, so it drops out.`;
    return e.stars ? `${up(it)} worked in ${e.good} of ${e.tries}, so it comes back once more.` : `${up(it)} was not there yet, so it gets a break.`;
  };
  const follows = (x: Planned, i: number): string => {
    const f = x.focus, it = f ? say(f.key).it : '', last = planned[i - 1], soon = planned[i + 1];
    if (x.kind === 'rest') {
      return `Day ${last.kind === 'light' ? soon.n : last.n} is ${jump ? 'full power' : 'a full day'}, so this one is free.`;
    }
    if (x.n === 1) return d.first && firstCm ? `You start at ${size(firstCm)}. Every later number is compared with it.` : 'Every later number is compared with today.';
    if (x.kind === 'test') {
      const done = x.taught.slice(0, 3).map((k) => say(k).it);
      return x.n === KINDS.length ? `Two weeks of ${list(done)}. Now it shows.` : `You worked on ${list(done)}. Now the number shows if it helps.`;
    }
    if (!f) return '';
    if (f.why === 'stays') return f.misses > 1 ? `${up(it)} stayed out twice, so today you compare: with the tip and without it.` : `${up(it)} was not there yet last time, so it comes back in small pieces.`;
    if (f.why === 'easy') return jump ? `Last time it was ${it} at full power. Today the same at half power.` : `Last time it was ${it}. Today only that, and nothing else.`;
    if (f.why === 'hold') return `Everything on your list works. This checks that ${it} still holds.`;
    const b = x.before, before = b && b.key !== f.key ? went(b) : null;
    if (f.why === 'again') return `${before && b?.last ? `${before} ` : ''}${up(it)} once more, and today it has to work every time.`;
    return before ? `${before} Next on your list is ${it}.` : b ? `After ${say(b.key).it} comes ${it}.` : `First on your list is ${it}.`;
  };
  const when = (x: { date: string }) => { const n = daysBetween(today, x.date); return n === 1 ? 'tomorrow' : `on day ${planned.find((q) => q.date === x.date)?.n ?? ''}`; };

  const step = (x: Planned, s: Slot): Step => {
    const f = x.focus, l = s.kind === 'warmup' ? null : byId(s.lesson), topic = byId(f?.lesson ?? null) ?? test, base = { id: `${x.n}-${s.kind}`, kind: s.kind, done: !!s.done, good: s.done?.tries ? s.done.good : null };
    const { spec } = l ?? topic, tries = spec.sets * spec.repsPerSet, minutes = Math.min(5, Math.max(2, l?.minutes ?? Math.round((60 + tries * (isJump(spec.exercise) ? 25 : 6) + (spec.sets - 1) * spec.restSeconds) / 60)));
    if (!l) {
      const far = x.kind === 'test' && main === 'broadjump';
      return { ...base, name: 'Warm up', minutes: 2, tries: 0, lesson: null, exercise: topic.spec.exercise,
        because: far ? 'People jump further the second time, only from getting used to it. So the first ones do not count.' : f ? `It wakes up what you need for ${say(f.key).it}.` : 'So that your first try is not a cold one.',
        how: [topic.warmUp ?? (isHit(main) ? 'Move your arm the same way ten times, slowly.' : jump ? 'Rise onto your toes and hold for a breath, five times.' : 'Do three small, slow ones.'), ...(far ? ['Then three easy jumps, each a bit further.'] : [])] };
    }
    const out = { ...base, name: l.title, minutes, tries, lesson: l.id, exercise: l.spec.exercise, how: l.how.slice(), because: l.because ?? l.spec.why };
    if (s.kind === 'tries') return { ...out, name: 'All together now', because: `${up(say(f!.key).it)} has to work inside the real thing too.` };
    if (s.kind === 'test') {
      const old = x.n === 1 ? null : bestCm;
      return { ...out, name: x.n === 1 && d.first ? 'Your first look' : l.title, because: x.n === 1 ? (d.first && firstCm ? `${size(firstCm)}, your best in the first look.` : 'This is your first number.') : old ? `Your best is ${size(old)}. That is the one to pass.` : 'The same as on day 1, so you can compare.' };
    }
    if (f!.why === 'stays' && f!.misses > 1) out.how = [`First two tries: think of “${l.spec.rules[0].cue}”`, 'Then try without thinking of it.', 'Keep the way that went better.'];
    else if ((f!.why === 'stays' && !l.easier) || (x.kind === 'light' && jump)) out.how = l.how.some((h) => /half power/i.test(h)) ? out.how : [jump ? 'Half power is enough today.' : 'Slowly today, and only as far as it goes well.', ...l.how.slice(0, 2)];
    return { ...out, because: f!.why === 'new' ? out.because : follows(x, x.n - 1) };
  };

  const nameOf = (x: Planned): string => {
    if (x.kind === 'rest') return 'Rest day';
    if (x.kind === 'test') return x.n === 1 ? 'Where you start' : x.n === KINDS.length ? 'The last test' : 'Halfway test';
    const f = x.focus!, title = byId(f.lesson)?.title ?? up(say(f.key).it);
    const it = up(say(f.key).it), again = f.why === 'again' && lessons.find((l) => (l.skill ?? l.id) === f.key)?.id === f.lesson;
    return f.why === 'easy' ? (jump ? `${it}, half power` : `Only ${say(f.key).it}`) : f.why === 'hold' ? 'Does it hold?' : again ? `${it}, once more`
      : f.why === 'stays' ? (f.misses > 1 ? 'With and without' : byId(f.lesson)?.easier ? title : `${it}, step by step`) : title;
  };
  const purposeOf = (x: Planned): string => {
    if (x.kind === 'rest') return main === 'broadjump' ? 'No training today. In one study, boys who had never trained gained 21 cm in eight weeks with two jump days a week.' : 'No training today. You come back fresh.';
    if (x.kind === 'test') return x.n === 1 ? (jump ? 'See how far you get today, and start with what costs you most.' : 'See what you can do today, and start with what costs you most.')
      : x.n === KINDS.length ? 'The same test as on day 1, with all you learned.' : 'The same test as on day 1, against your best.';
    const teaches = byId(x.focus!.lesson)?.teaches ?? up(say(x.focus!.key).it);
    return `${teaches}${x.kind === 'light' && jump ? ', without full power' : ''}.`;
  };

  const days = planned.map((x, i): PlanDay => {
    const steps = x.slots.map((s) => step(x, s)), sum = () => steps.reduce((a, s) => a + s.minutes, 0), warm = steps.find((s) => s.kind === 'warmup');
    if (warm && sum() < 6) warm.minutes += 6 - sum();
    return { n: x.n, date: x.date, kind: x.kind, rest: x.kind === 'rest', name: nameOf(x), purpose: purposeOf(x), because: follows(x, i), state: x.state, cm: x.state === 'ahead' || x.kind === 'rest' ? null : x.n === 1 && d.first ? Math.max(firstCm ?? 0, cmOn(x.date) ?? 0) || null : cmOn(x.date), minutes: sum(), steps };
  });

  // ---- Today. A day that was finished today is still today's day, and the next one starts tomorrow.
  const at = planned.findIndex((x) => x.state === 'today'), ended = planned.findIndex((x) => x.state === 'done' && x.kind !== 'rest' && x.date === today);
  const i = at >= 0 ? at : ended, day = days[i] ?? null, x = planned[i], open = day?.steps.find((s) => !s.done) ?? null, tomorrow = i >= 0 ? days[i + 1] ?? null : null;
  const finished = !!day && !day.rest && !open, over = !day && planned.every((q) => q.state === 'done');
  const daily = (): Goal[] => {
    if (!day || day.rest) return [];
    const on = d.log.filter((e) => e.day === today), goal = (id: string, text: string, have: number, need: number): Goal => ({ id, text, have: Math.min(have, need), need, done: have >= need });
    const f = x.focus, out: Goal[] = [], lesson = f && day.steps.find((s) => s.kind === 'lesson');
    // As many as two stars ask for, so the goal and "it works now" are the same thing.
    if (f && lesson) { const need = Math.max(1, Math.ceil(lesson.tries * 0.7)); out.push(goal('skill', `${spell(need)} ${say(f.key).goal}`, Math.max(0, ...on.filter((e) => e.key === f.key).map((e) => e.good), lesson.good ?? 0), need)); }
    const trial = day.steps.find((s) => s.kind === 'test' || s.kind === 'tries');
    if (day.kind === 'test' && day.n > 1 && jump) {
      const old = Math.max(d.first ? firstCm ?? 0 : 0, ...mine.filter((m) => m.day < today).map((m) => m.cm));
      if (old > 0) out.push(goal('best', `One jump past ${size(old)}`, (cmOn(today) ?? 0) > old ? 1 : 0, 1));
    }
    if (trial && out.length < 2) out.push(goal('tries', day.n === 1 && d.first ? 'Your first number' : `${spell(trial.tries)} ${jump ? 'full jumps' : 'tries'}, measured`, trial.done ? trial.tries : Math.max(0, ...on.filter((e) => e.key === 'test').map((e) => e.tries)), day.n === 1 && d.first ? 1 : trial.tries));
    const warm = day.steps.find((s) => s.kind === 'warmup');
    if (warm && out.length < 2) out.push(goal('warm', 'Warm up before the first try', warm.done ? 1 : 0, 1));
    out.push(goal('all', `${day.steps.length === 2 ? 'Both' : `All ${spell(day.steps.length).toLowerCase()}`} steps of today`, day.steps.filter((s) => s.done).length, day.steps.length));
    return out;
  };
  const line = over || !day ? (over ? 'Fourteen days done. More weeks bring more, so you can start the next fourteen.' : `The plan starts ${when(days.find((q) => q.state === 'ahead')!)}.`)
    : day.rest ? `Rest is part of the plan, and your streak stays. ${tomorrow ? `Tomorrow: ${tomorrow.name}.` : ''}`.trim()
    : !open ? `Done for today. ${tomorrow ? (tomorrow.rest ? 'Tomorrow is free, and your streak stays.' : `Tomorrow: ${tomorrow.name}.`) : 'That was the last day.'}`
    : `${x.late > 0 && !day.steps.some((s) => s.done) ? 'The plan waited for you, nothing is lost. ' : ''}${open.kind === 'warmup' ? day.because : open.because}`;

  // ---- What the body can do now. Every level and badge stands for something that was measured.
  const fixed = fixedIn(d.log), first = mine[0], opening = first ? bestIn(mine.filter((m) => m.day === first.day)) : null, g = opening && best ? gap(opening, best) : null, tests = d.log.filter((e) => e.key === 'test' && e.tries), whole = tests.find((e) => e.stars >= FIXED_STARS), clean = tests.find((e) => e.stars === 3);
  const start = d.log.find((e) => e.tries)?.day ?? (firstCm ? d.start : null), hit = goalCm ? mine.find((m) => m.cm >= goalCm) : undefined, far = main === 'broadjump' ? 'further' : 'higher';
  type Rung = Omit<Level, 'n' | 'reached'> & { day: string | null };
  const skills = [...new Set(d.lessons.slice(0, -1).map((l) => l.key))], shown = [...skills.filter((k) => fixed.has(k)), ...skills.filter((k) => !fixed.has(k))].slice(0, 4);
  const rungs: Rung[] = [
    { name: jump ? (firstCm ? `Jumps ${size(firstCm)}` : 'Jumps, and it is measured') : 'Does a counted set', how: jump ? 'One measured jump' : 'One measured set', day: start },
    ...shown.map((k): Rung => ({ name: say(k).can, how: `Two stars in “${lessons.find((l) => (l.skill ?? l.id) === k)?.title ?? up(say(k).it)}”`, day: fixed.get(k)?.day ?? null })),
    jump ? { name: `Jumps ${far} than on day 1`, how: 'By more than the camera can be off', day: g?.sure ? best!.day : null } : { name: 'Puts it all together', how: `Two stars in “${test.title}”`, day: whole?.day ?? null },
    goalCm ? { name: `Jumps ${size(goalCm)}`, how: 'Your own goal', day: hit?.day ?? null } : { name: 'Clean from first to last', how: `Three stars in “${test.title}”`, day: clean?.day ?? null },
  ];
  const levels = [...rungs.filter((r) => r.day).sort((a, b) => (a.day! < b.day! ? -1 : a.day! > b.day! ? 1 : 0)), ...rungs.filter((r) => !r.day)].map((r, n): Level => ({ n: n + 1, name: r.name, how: r.how, reached: !!r.day }));
  const badges: Badge[] = [
    ...(first ? [{ id: 'first', name: 'First number', text: `${size(first.cm)}, measured`, day: first.day }] : []),
    ...[...fixed].map(([k, e]) => ({ id: `fixed-${k}`, name: say(k).can, text: `${e.good} of ${e.tries} tries`, day: e.day })),
    ...(g?.sure ? [{ id: 'further', name: `${up(far)} than day 1`, text: `${g.cm} cm more, and the two measurements can be ${g.off} cm off`, day: best!.day }] : []),
    ...(hit ? [{ id: 'goal', name: 'Goal reached', text: `${size(hit.cm)}, and you asked for ${size(goalCm!)}`, day: hit.day }] : []),
    ...(mine.length >= 50 ? [{ id: 'fifty', name: 'Fifty jumps', text: 'Fifty measured jumps', day: mine[49].day }] : []),
  ];

  const told = path.basis === 'seen' || path.basis === 'measured' ? lessons.slice(0, -1).flatMap((l) => shortSaw(l, say(l.skill ?? l.id)) ?? []).slice(0, 3) : [];
  return {
    title: path.title, goal: path.goal ?? path.title, goalLine: path.goalLine ?? null, goalCm, firstCm, bestCm, saw: told, why: path.why ?? '', madeUp: !!d.madeUp, days,
    today: { day, step: open, line, finished, tomorrow, goals: daily(), streak: streakOn(p, now).days, xp: todayOn(p, now).xp },
    levels, level: levels.filter((l) => l.reached).at(-1) ?? null, badges,
  };
}

// ---- A made-up player, for a visitor who wants to see a plan in the middle of it.

/** Tries as the camera would have measured them: the first `good` meet every target, the others miss by a little. */
export function madeUpTries(l: Lesson, good: number, cm: number | null): Rep[] {
  return Array.from({ length: l.spec.sets * l.spec.repsPerSet }, (_, i) => {
    const rep: Rep = { n: i + 1, start: i * 9000, bottom: i * 9000 + 700, end: i * 9000 + 1500, seenBy: 'camera', lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null };
    for (const r of l.spec.rules) rep[r.metric] = i < good === (r.is === 'atLeast') ? r.value * 1.04 : r.value * 0.86;
    if (cm && l.spec.exercise === 'broadjump') rep.distanceCm = cm - 3 * i;
    if (cm && l.spec.exercise === 'highjump') rep.heightCm = cm - i;
    return rep;
  });
}

/** Day 6 of 14. Every number is invented, and the plan says so with `madeUp`. */
export function samplePlayer(now: Date): { path: GoalPath; progress: Progress; marks: Mark[] } {
  const at = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n - 6, 17), exercise = 'broadjump' as const, marks: Mark[] = [];
  const mark = (n: number, ...cm: number[]) => { for (const c of cm) marks.push({ day: dayOf(at(n)), exercise, cm: c, error: 10 }); };
  const path = savedPath('Add 10 cm to my broad jump', 'Made-up player. Nobody jumped these numbers.', 'made-up', {
    exercise, jumps: [{ cm: 194, numbers: { armSwing: 21, extendAngle: 148, landAngle: 141 }, note: null }, { cm: 198, numbers: { armSwing: 24, extendAngle: 151, landAngle: 143 }, note: null }],
  });
  mark(1, 194, 198);
  let progress = startDays(newProgress(), path, at(1));
  progress = { ...progress, days: { ...progress.days!, madeUp: true } };
  // Good tries of each game he played, and his best jump in it. The arms fail on day 1, work on day 2, and the push half works on day 4.
  const games: Record<number, [good: number, cm: number][]> = { 1: [[0, 196]], 2: [[3, 171]], 4: [[2, 203], [2, 206]] };
  for (let n = 1; n < 6; n++) for (const _ of [1, 2, 3]) {
    const plan = dayPlan(path, progress, at(n), marks), { step } = plan.today, l = path.lessons.find((x) => x.id === step?.lesson);
    if (!step) break;
    if (!l) { progress = tickWarmUp(progress, plan, at(n)); continue; }
    const [good, cm] = games[n].shift()!, tries = madeUpTries(l, good, cm);
    mark(n, ...tries.flatMap((r) => r.distanceCm ?? []));
    progress = finishLesson(progress, l, { phase: 'done', set: 1, rep: tries.length, score: good * 100, streak: 0, form: 1, cue: null, last: tries.at(-1)! }, tries, at(n)).progress;
  }
  return { path, progress, marks };
}
