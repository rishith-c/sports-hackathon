import { type Exercise, isJump, type Rule } from '../../src/contract';
import { studyFor } from '../know/find';
import { barFor, drillOf, isDrill, moveOf, passDrill } from './drills';
import { careFor, type GoalPath, minutesFor, passFor, type PathLesson, ruleFor } from './path';
import { aim, faultIn, known, type Note, rank, show, shortfall } from './saw';
import { skillOf, TAUGHT, type SkillId } from './skills';
import { isStrike, passStrike, strikeOf, strikeRules } from './strikes';
import { WORDS } from './words';

/** Looks at the plan again after each lesson. Pure and at once: no network, and the plan that comes in is not changed. */

export interface Result {
  /** Id of the lesson that was just done. */
  lesson: string;
  stars: number;
  /** False when it was stopped early, or when no sensor saw it. */
  measured: boolean;
  /** The best try, in cm, and how far that can be off. Only needed for "Best jump". */
  cm?: number | null;
  off?: number | null;
  /** What Astra said last, when it looked. */
  note?: Note | null;
}
export interface Step { plan: GoalPath; /** Null when the plan is finished. */ lesson: PathLesson | null; /** One line: why this one now. */ because: string }

const MOST = 7, EASIER = 2;
const isTest = (plan: GoalPath, l: PathLesson) => l === plan.lessons.at(-1);

/** The same lesson, a lower bar and other words. The id stays, so its stars and the lessons behind it keep working. */
function easier(l: PathLesson): PathLesson {
  if (isStrike(l.skill)) {
    const s = strikeOf(l.skill), times = (l.easier ?? 0) + 1, first = times === 1, title = first ? s.names[2] : s.names[0];
    const spec = { ...l.spec, title, rules: strikeRules(l.skill, -times), repsPerSet: Math.min(l.spec.repsPerSet, 6) }, tries = spec.sets * spec.repsPerSet;
    return { ...l, title, how: first ? s.easy : s.how, spec, tries, easier: times, pass: passStrike(l.skill, tries), minutes: minutesFor(spec, l.warmUp) };
  }
  if (isDrill(l.skill)) {
    const d = drillOf(l.skill), times = (l.easier ?? 0) + 1, first = times === 1, title = first ? d.names[2] : d.names[0], reps = l.spec.move?.kind === 'hold' ? 2 : Math.ceil(d.tries / 2);
    const spec = { ...l.spec, title, rules: barFor(l.skill, -times), repsPerSet: Math.min(l.spec.repsPerSet, reps) }, tries = spec.sets * spec.repsPerSet;
    return { ...l, title, how: first ? d.easy : moveOf(l.skill).how, spec, tries, easier: times, pass: passDrill(l.skill, tries), minutes: minutesFor(spec, l.warmUp) };
  }
  if (!known(l.skill)) return l;
  const s = skillOf(l.skill), w = WORDS[l.skill], times = (l.easier ?? 0) + 1, rule = l.spec.rules[0]!, fine = l.skill === 'squatSteady';
  const value = rule.value - (s.hard - s.easy) / 4, title = times === 1 ? w.names[2] : w.names[0], how = times === 1 ? w.easy : s.how;
  const rules: Rule[] = [{ ...rule, value: fine ? Math.round(value * 100) / 100 : Math.round(value) }];
  const spec = { ...l.spec, title, rules, repsPerSet: Math.min(l.spec.repsPerSet, 3) }, tries = spec.sets * spec.repsPerSet;
  const { warmUp: _, ...rest } = l;
  // The sentence from the first look names the bar, so it goes down with it.
  const because = l.because?.replace(`${rule.value}°`, `${rules[0]!.value}°`);
  return { ...rest, ...(because ? { because } : {}), title, how, spec, tries, easier: times, pass: passFor(l.skill, spec.exercise, tries), ...(w.warmUp ? { warmUp: w.warmUp } : {}), minutes: minutesFor(spec, w.warmUp) };
}

/** A lesson for something that Astra saw only now. */
function fresh(plan: GoalPath, skill: SkillId, because: string): PathLesson {
  const s = skillOf(skill), w = WORDS[skill], like = plan.lessons.find((l) => l.spec.exercise === plan.exercise && !l.spec.move && l !== plan.lessons.at(-1)) ?? plan.lessons.find((l) => !l.spec.move) ?? plan.lessons[0]!;
  const { move: _, ...same } = like.spec, jump = isJump(plan.exercise);
  const spec = { ...same, title: w.names[0], exercise: plan.exercise, sets: 1, repsPerSet: jump ? Math.min(5, same.repsPerSet) : same.repsPerSet, rules: [ruleFor(skill, 0, 100)], why: s.why, airpods: s.airpods.place }, study = studyFor(plan.exercise, skill, plan.evidence);
  let n = plan.lessons.length + 1;
  while (plan.lessons.some((l) => l.id === `${plan.id}-${n}`)) n++;
  return {
    id: `${plan.id}-${n}`, title: w.names[0], teaches: s.teaches, how: s.how, needs: 'camera', optional: false, xp: 20, spec, place: s.airpods.place, placeWhy: s.airpods.why, card: null, skill,
    ...(study ? { study } : {}), because, pass: passFor(skill, plan.exercise, spec.repsPerSet), tries: spec.repsPerSet, ...(w.warmUp ? { warmUp: w.warmUp } : {}), minutes: minutesFor(spec, w.warmUp),
  };
}

/** Which lesson comes now, and why. Give it the plan as it was before this lesson. */
export function next(plan: GoalPath, r: Result): Step {
  const at = plan.lessons.findIndex((l) => l.id === r.lesson), now = plan.lessons[at], lessons = [...plan.lessons], done = new Set(plan.done ?? []);
  const left = () => lessons.find((l) => !l.optional && !done.has(l.id)) ?? null;
  const step = (lesson: PathLesson | null, because: string): Step =>
    ({ lesson, because, plan: { ...plan, lessons, done: [...done], next: lesson && { lesson: lesson.id, because, minutes: lesson.minutes ?? minutesFor(lesson.spec, lesson.warmUp) } } });
  const why = (l: PathLesson | null) => l?.because ?? l?.spec.why ?? '';
  if (!now) { const l = left(); return step(l, why(l)); }

  const test = isTest(plan, now), e: Exercise = plan.exercise, start = plan.firstCm ?? null;
  // Against the first look, and only by more than the camera can be off. Without both numbers the stars decide.
  const beats = test && start && r.cm ? r.cm > start + (r.off ?? 0) : null, passed = beats ?? (r.measured && r.stars > 0);
  if (passed) done.add(now.id);
  // Practising an old lesson again, or an extra one with AirPods, does not turn the plan around.
  else if (done.has(now.id) || now.optional) { const l = left(); return step(l, why(l)); }
  else if (!r.measured && beats === null) return step(now, 'That one was not measured, so it does not count. Once more.');

  if (test && passed) {
    const to = aim(plan.goal, e, start), got = start && r.cm ? `You started at ${show(start, e)} and jumped ${show(r.cm, e)}.` : 'That was the last lesson of this plan.';
    for (const l of lessons) if (!l.optional) done.add(l.id);
    return step(null, to && r.cm ? `${got} ${r.cm >= to ? 'That is your goal.' : `Your goal is ${show(to, e)}.`}` : got);
  }

  const fault = careFor(plan.goal).hurts ? null : faultIn(r.note, e), upcoming = passed ? left() : now;
  const had = fault && lessons.some((l) => l.skill === fault && !isTest(plan, l) && done.has(l.id));
  const bigger = fault && fault !== now.skill && !had && TAUGHT[e].includes(fault) && upcoming && (isTest(plan, upcoming) || (upcoming.skill !== fault && rank(e, fault) < rank(e, upcoming.skill)));
  if (bigger) {
    const said = shortfall(r.note), because = said ? `Something bigger showed up: ${said}.` : 'Astra saw something bigger in your last one, so this comes first.';
    const old = lessons.findIndex((l, i) => l.skill === fault && !done.has(l.id) && i < lessons.length - 1);
    const l = old >= 0 ? { ...lessons.splice(old, 1)[0]!, because } : fresh(plan, fault, because);
    // Full: the last thing that was still planned makes room. A second round of something goes before anything new.
    const out = lessons.length >= MOST ? lessons.slice(0, -1).filter((x) => !done.has(x.id) && x.id !== now.id).at(-1) : null;
    if (out) lessons.splice(lessons.indexOf(out), 1);
    if (lessons.length < MOST) {
      lessons.splice(lessons.indexOf(left()!), 0, l);
      apart(plan, lessons, done);
      return step(l, because);
    }
  }
  if (passed) { apart(plan, lessons, done, now); const l = left(); return step(l, `Passed. ${why(l)}`.trim()); }
  if (test) {
    const missed = start && r.cm ? `${show(r.cm, e)}${r.cm > start ? ` is too close to your ${show(start, e)} to call` : `, and you started at ${show(start, e)}`}.` : 'Not yet.';
    return step(now, `${missed} Rest, then once more.`);
  }

  if ((now.easier ?? 0) >= EASIER) {
    // A coach does not try the same thing for ever: something else first, and this again before the last jump.
    const later = lessons.splice(at, 1)[0]!;
    lessons.splice(lessons.length - 1, 0, { ...later, easier: 0, because: 'This one did not work earlier, so it gets a second chance.' });
    apart(plan, lessons, done, now);
    const l = left()!;
    return step(l, isTest({ ...plan, lessons }, l) ? 'Enough of that one for today. Now show what you have.' : `Enough of that one for now. ${why(l)}`.trim());
  }
  const l = lessons[at] = easier(now), said = fault === now.skill ? shortfall(r.note) : null;
  return step(l, `${said ? `Not yet: ${said}.` : 'Not yet.'} Now the same thing in smaller steps.`);
}

/** Never the same thing twice in a row, among the lessons that are left. `before` is what was just passed. In a sport two kinds of push-up are the same thing. */
function apart(plan: GoalPath, lessons: PathLesson[], done: Set<string>, before?: PathLesson): void {
  const mixed = lessons.some((l) => l.spec.move), thing = (l: PathLesson | undefined) => l && (mixed && !isStrike(l.skill) ? l.spec.move?.name ?? l.spec.exercise : l.skill);
  const left = lessons.slice(0, -1).filter((l) => !done.has(l.id)), kept: PathLesson[] = [];
  while (left.length) {
    const last = thing(kept.at(-1) ?? before), i = left.findIndex((l) => thing(l) !== last);
    if (i >= 0) { kept.push(left.splice(i, 1)[0]!); continue; }
    // Only the same thing is left: something new in between, or that round goes.
    const used = [...lessons, ...kept].map((l) => l.skill), other = mixed ? null : TAUGHT[plan.exercise].find((s) => !used.includes(s) && !skillOf(s).needsAirpods && rank(plan.exercise, s) < 99);
    if (!other) { left.shift(); continue; }
    kept.push(fresh({ ...plan, lessons: [...lessons, ...kept] }, other, skillOf(other).why)); left.length = Math.min(left.length, lessons.length < MOST ? 1 : 0);
  }
  lessons.splice(0, lessons.length - 1, ...lessons.slice(0, -1).filter((l) => done.has(l.id)), ...kept);
}
