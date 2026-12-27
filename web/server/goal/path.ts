import { z } from 'zod';
import { EXERCISES, type Exercise, GameSpec, isHit, isJump, PLACES, type Rule } from '../../src/contract';
import { Move } from '../../src/moves';
import { evidenceOf, isEvidence } from '../know/evidence';
import { studyFor } from '../know/find';
import { FACTS, type Fact, type FactId } from './questions';
import { buildMix, line, wantsMix } from './mix';
import { bestCm, goalLine, inOrder, look, type Saw, show } from './saw';
import { cueText, GENTLE, skillOf, SKILLS, TAUGHT, type SkillId } from './skills';
import { WORDS } from './words';

/**
 * Makes the lessons of a path from the few things the AI chose. Used for the AI's paths and for the saved ones, so every
 * path is checked the same way. Runs on the server and in the page, so nothing here may need either.
 */

/** One quick question before a lesson. `right` is the place of the right answer. */
const Card = z.object({ ask: z.string(), answers: z.array(z.object({ text: z.string() })), right: z.number(), because: z.string() });
export type Card = z.infer<typeof Card>;

/** A Lesson from src/learn, with where the AirPods go and one question. */
const PathLesson = z.object({
  id: z.string(), title: z.string(), teaches: z.string(), how: z.array(z.string()), needs: z.enum(['camera', 'airpods']), optional: z.boolean(), xp: z.number(),
  /** `move` is there for a movement from src/moves, such as a lunge. Then `exercise` is only the family for the engine and says nothing about the lesson. */
  spec: GameSpec.extend({ move: Move.optional() }),
  place: z.enum(PLACES), placeWhy: z.string(), card: Card.nullable(),
  /** What it teaches, as the id in skills.ts, or in drills.ts when spec.move is there. */
  skill: z.string(),
  /** The study behind it, for one quiet line: "Why: {why}, study from {year}", which opens link. Missing on paths from before, and when nobody studied it. */
  study: z.object({ id: z.string(), why: z.string(), year: z.number(), link: z.string() }).optional(),
  // Missing on paths from before 14:40 on 2026-12-27.
  /** One sentence that points at the player's own jump. Without a first look it gives the reason of the lesson, and never pretends to have seen one. */
  because: z.string().optional(),
  /** What counts as passed, in plain words. The same as one star. */
  pass: z.string().optional(),
  tries: z.number().optional(),
  /** One drill without jumping, to do first. */
  warmUp: z.string().optional(),
  /** About how long it takes. Our own estimate. */
  minutes: z.number().optional(),
  /** How often it was made easier after a miss. */
  easier: z.number().optional(),
});
export type PathLesson = z.infer<typeof PathLesson>;

/** A Unit from src/learn for one goal. The page checks what the server sends with this. */
export const GoalPath = z.object({
  id: z.string(), title: z.string(), lessons: z.array(PathLesson),
  goal: z.string(), exercise: z.enum(EXERCISES),
  /** One to three sentences for the top of the path. Always show it: the honest part and the advice about pain are in here. */
  why: z.string(),
  source: z.enum(['codex', 'on-device-ai', 'saved']),
  /** Why it is a saved one. Show it. */
  note: z.string().optional(),
  /** The studies the AI named, as ids in know/evidence.ts. Only ids that are really there. */
  evidence: z.array(z.string()).optional(),
  // Missing on paths from before 14:40 on 2026-12-27.
  /** "From 2.03 m to 2.13 m". The first number is measured, the second one is the player's own words. */
  goalLine: z.string().optional(),
  /** What the plan was written from: Astra saw the first jumps, only our numbers, or the goal alone. */
  basis: z.enum(['seen', 'measured', 'goal']).optional(),
  /** The best of the first look, in cm. Null when it was not measured. */
  firstCm: z.number().nullable().optional(),
  /** Lessons that were passed, by id. Written by next() in plan.ts. */
  done: z.array(z.string()).optional(),
  /** The one thing to do now. `lesson` is an id in lessons. Null when the plan is finished. */
  next: z.object({ lesson: z.string(), because: z.string(), minutes: z.number() }).nullable().optional(),
});
export type GoalPath = z.infer<typeof GoalPath>;

/** What the AI chose, from PathPlanner.swift. Nothing in it is trusted. */
export interface RawPath {
  player?: string;
  exercise?: string;
  skills?: string[];
  testReps?: number;
  title?: string;
  /** From here on only Astra sends these. */
  reps?: number;
  restSeconds?: number;
  evidence?: string[];
  /** One for each skill, in the same order: why it matters for this goal. */
  reasons?: string[];
  /** For a sport or a way to move: different exercises in order, each with its name, why it helps there, how many and how strict. */
  mix?: { exercise: string; title?: string; because?: string; tries?: number; level?: string }[];
  /** The lesson at the end of a mix: the goal itself. */
  last?: { exercise: string; title?: string; because?: string };
  /** What the player gets out of it, in one sentence. */
  gives?: string;
}

type Player = 'beginner' | 'regular' | 'athlete';

/** Where on the road from `easy` (0) to `hard` (1) the first lesson and the test sit. */
export const ROAD: Record<Player | 'gentle', [number, number]> = {
  gentle: [0, 0.1], beginner: [0, 0.3], regular: [0.15, 0.55], athlete: [0.35, 0.85],
};

export const TEST: Record<string, { title: string; teaches: string; how: string[]; fact: FactId; name: string }> = {
  broadjump: { title: 'Best jump', teaches: 'Everything so far, in one jump', how: ['Swing, push, land.', 'Give it all you have.'], fact: 'broad-heels', name: 'Jump further' },
  highjump: { title: 'Best jump', teaches: 'Everything so far, in one jump', how: ['Dip, push, reach.', 'Give it all you have.'], fact: 'flight-time', name: 'Jump higher' },
  squat: { title: 'Best set', teaches: 'Everything so far, in one set', how: ['Same squat, every time.', 'Every good one scores.'], fact: 'squat-muscles', name: 'Stronger legs' },
  pushup: { title: 'Best set', teaches: 'Everything so far, in one set', how: ['Same push-up, every time.', 'Every good one scores.'], fact: 'pushup-muscles', name: 'Better push-ups' },
};
const GENTLE_TEST = { title: 'All of it, still easy', teaches: 'Everything so far, no rush', how: ['Small and slow.', 'If anything hurts, stop.'] };

/** What the player said about their body. The AI is not trusted with this. */
export interface Care { /** Pain, illness or old age: small, slow and no jumps. */ hurts: boolean; exercise: 'squat' | 'pushup' | null }

const HURTS = /\b(pains?|painful|hurts?|hurting|injur\w*|sore|ach(e|es|ing|y)|arthritis|surgery|sprain\w*|torn|tear|tendon\w*|tendin\w*|rehab\w*|physio\w*|herniat\w*|slipped dis[ck]|sciatica|fractur\w*|pregnan\w*|postpartum|heart (condition|disease|attack|problem)|dizzy|faint\w*|osteo\w*|recover\w* from|concussion)\b|\b(bad|weak|dodgy|stiff|broken|busted|messed up|trick) (knees?|back|hips?|ankles?|shoulders?|wrists?|elbows?|neck|leg|foot|feet|arm)\b|\b(knees?|back|hips?|ankles?|shoulders?|wrists?|elbows?|neck|foot|feet) (is|are) (bad|weak|stiff|broken|killing|messed)/i;
const LEGS = /\b(knees?|ankles?|hips?|leg|legs|foot|feet|shins?|calf|calves|achilles|hamstrings?|quads?|toes?)\b/i;
const ARMS = /\b(shoulders?|wrists?|elbows?|arms?|hands?|chest)\b/i;

const OLDER = /\b(elderly|old age|frail)\b|\b(6[5-9]|[7-9]\d) ?(years? old|yo\b)|\b(i'?m|i am|age|aged) (6[5-9]|[7-9]\d)\b(?! ?(kg|kilos?|cm|lbs?|pounds?|%))/i;

export function careFor(goal: string): Care {
  if (OLDER.test(goal) && !HURTS.test(goal)) return { hurts: true, exercise: 'squat' };
  if (!HURTS.test(goal)) return { hurts: false, exercise: null };
  // Move the part that does not hurt. A landing goal still gets the bend of a landing, small and slow, without a jump.
  const legs = LEGS.test(goal) && !/\bland/i.test(goal);
  return { hurts: true, exercise: legs && !ARMS.test(goal) ? 'pushup' : 'squat' };
}

/** A sentence for the AI, so it writes for this player from the start. */
export const hintFor = (care: Care) =>
  care.exercise ? `The player needs a gentle path. Use ${care.exercise}, and only ${GENTLE[care.exercise]!.join(', ')}.` : '';

/** The goal's own words about the player count more than the AI's guess. The AI called nearly everyone an athlete. */
export const playerIn = (goal: string): Player | null =>
  /\b(first|beginner|never|new to|start(ing)?|can'?t (even )?do)\b/i.test(goal) ? 'beginner' : /\b(athlete|pro|elite|varsity|advanced|compet\w+)\b/i.test(goal) ? 'athlete' : null;

/** How the path helps, in words written here. It says what the player gets, never what we cannot do. */
function whyFor(goal: string, exercise: Exercise, taught: SkillId[], care: Care): string {
  if (care.hurts) return 'Ask a doctor or physio before you start, and stop if it hurts. This path is small and slow on purpose, so there are no jumps in it.';
  const first = taught.slice(0, 2).map((id) => skillOf(id).teaches.toLowerCase());
  const plan = `First you learn to ${first.join(', then to ')}. ${isJump(exercise) ? 'It ends with your best jump.' : 'It ends with one full set.'}`;
  if (/long jump|triple jump/i.test(goal)) return `This trains a standing jump, without the run-up. ${plan}`;
  return plan;
}

/** How often and how much, from the first study about practice that the AI named. */
function habit(named: string[]): string {
  const id = named.find((e) => isEvidence(e) && evidenceOf(e).about === 'practice');
  return id && isEvidence(id) ? evidenceOf(id).say : '';
}

const round = (v: number, metric: Rule['metric']) =>
  metric === 'shake' ? Math.round(v * 100) / 100 : metric === 'downMs' || metric === 'upMs' ? Math.round(v / 100) * 100 : Math.round(v);

export function ruleFor(id: SkillId, road: number, points: number, second = false): Rule {
  const s = skillOf(id);
  const cue = (second && s.cues[1]) || s.cues[0];
  return { metric: s.metric, is: s.is, value: round(s.easy + (s.hard - s.easy) * road, s.metric), cue: cueText(cue), points };
}

/** The right answer moves with the lesson number, and is the same every time that lesson is shown. */
function cardFor(id: FactId, n: number): Card {
  const f: Fact = FACTS[id];
  const count = f.answers.length;
  const right = count === 2 ? (n + (n >> 1)) % 2 : n % count;
  const answers = f.answers.map((_, i) => ({ text: f.answers[(i - right + count) % count]! }));
  return { ask: f.ask, answers, right, because: f.because };
}

/** Deep and High cannot be in one path. Smooth and Fast can: they are different ways to come up, in different lessons. */
const opposite = (a: SkillId, b: SkillId) => {
  const x = skillOf(a), y = skillOf(b);
  return x.metric === y.metric && x.is !== y.is && x.metric !== 'upMs' && x.exercise === y.exercise;
};
/** One star needs half of the points, and a try that nobody saw does not count against the player. */
export const passFor = (skill: SkillId, exercise: Exercise, tries: number) => `${Math.ceil(tries / 2)} of ${tries} ${exercise === 'pushup' ? 'push-ups' : exercise === 'squat' ? 'squats' : 'jumps'} with ${WORDS[skill].good}`;
/** Our own estimate: half a minute to read, the warm-up, and 20 s for a jump, 6 s for a rep, 3 s for a punch, 5 s for a piece of a hold and 2 s for two steps. */
export const minutesFor = (spec: PathLesson['spec'], warmUp?: string) =>
  Math.max(1, Math.round((30 + (warmUp ? 40 : 0) + spec.sets * spec.repsPerSet * (spec.move ? { reps: 6, hold: 5, cycle: 2 }[spec.move.kind] : isJump(spec.exercise) ? 20 : isHit(spec.exercise) ? 3 : 6) + (spec.sets - 1) * spec.restSeconds) / 60));

const isSkill = (id: string): id is SkillId => Object.hasOwn(SKILLS, id);

export interface Built { path: GoalPath; /** What had to be put right, for the test. */ fixes: string[] }

/**
 * Builds the path. While the AI is still writing (`whole` false) it returns only lessons that will not change any more.
 * Null until there is something to show, or when the AI ignored that the player is in pain.
 */
export function buildPath(raw: RawPath, goal: string, id: string, whole: boolean, source: GoalPath['source'] = 'on-device-ai', note?: string, looked: Saw | null = null): Built | null {
  const fixes: string[] = [];
  const exercise = raw.exercise as Exercise;
  if (!EXERCISES.includes(exercise)) return null;
  const care = careFor(goal);
  // A sport needs more than one exercise. Nothing of it is shown before the end, because the order can still change.
  if (!care.hurts && wantsMix(goal, raw.mix)) return whole ? { fixes, path: buildMix(raw, goal, id, source, note, looked, fixes) } : null;
  if (!TAUGHT[exercise].length) return null;
  if (care.exercise && exercise !== care.exercise) return null;
  // The first look can only speak for its own movement. It can still change the order, so nothing is shown before the end.
  const saw = looked?.exercise === exercise && !care.hurts ? looked : null;
  if (saw && !whole) return null;

  const allowed: SkillId[] = care.hurts ? GENTLE[exercise]! : TAUGHT[exercise];
  let taught: SkillId[] = [];
  for (const s of raw.skills ?? []) {
    if (!isSkill(s) || !allowed.includes(s)) fixes.push(`dropped ${s}`);
    else if (taught.includes(s)) fixes.push(`dropped second ${s}`);
    else if (taught.some((t) => opposite(t, s))) fixes.push(`dropped opposite ${s}`);
    else if (taught.length < 5) taught.push(s);
  }
  if (!whole && !taught.length) return null;
  // The test needs two skills of the movement itself that the camera can see.
  const own = (s: SkillId) => !skillOf(s).needsAirpods && (skillOf(s).exercise ?? exercise) === exercise;
  if (whole) {
    for (const s of allowed) {
      if (taught.length >= 3 && new Set(taught.filter(own).map((t) => skillOf(t).metric)).size >= 2) break;
      if (!taught.includes(s) && !taught.some((t) => opposite(t, s))) { taught.push(s); fixes.push(`added ${s}`); }
    }
  }

  const player: Player = playerIn(goal) ?? (raw.player === 'beginner' ? 'beginner' : 'regular');
  const [start, end] = ROAD[care.hurts ? 'gentle' : player];
  const jump = isJump(exercise), firstCm = bestCm(saw);
  taught = inOrder(saw, exercise, taught, allowed.filter((s) => !skillOf(s).needsAirpods && !taught.some((t) => t !== s && opposite(t, s) && !look(saw, exercise, s, skillOf(s).easy).order)), (s) => ruleFor(s, start, 100).value);
  // Nobody in these studies was in pain, so a gentle path does not lean on them.
  const named = care.hurts ? [] : [...new Set(raw.evidence ?? [])].filter((e) => {
    const ok = isEvidence(e) && evidenceOf(e).movement.includes(exercise);
    if (!ok) fixes.push(`dropped study ${e}`);
    return ok;
  });
  /** What the AI asked for, inside what a person who just started can do. */
  const within = (v: number | undefined, low: number, high: number, or: number) => (care.hurts || !Number.isFinite(v) ? or : Math.min(high, Math.max(low, Math.round(v!))));
  const lessons: PathLesson[] = [];
  // No question comes up twice in a path. The one for the test is kept for the test.
  const asked = new Set<FactId>([TEST[exercise].fact]);
  const add = (l: { skill: SkillId; title: string; teaches: string; how: string[]; why: string; rules: Rule[]; facts: (FactId | undefined)[]; sets: number; reps: number; xp: number; optional: boolean; exercise: Exercise; because: string; pass: string; warmUp?: string }) => {
    const n = lessons.length + 1;
    const { airpods } = skillOf(l.skill);
    const fact = l.facts.find((f) => f && !asked.has(f)), study = care.hurts ? null : studyFor(l.exercise, l.skill, named);
    if (fact) asked.add(fact);
    const spec: GameSpec = {
      title: l.title, goal, exercise: l.exercise, sets: l.sets, repsPerSet: l.reps,
      restSeconds: care.hurts ? 60 : within(raw.restSeconds, 30, 90, isJump(l.exercise) ? 45 : 30), rules: l.rules, why: l.why, airpods: airpods.place,
    };
    lessons.push({
      id: `${id}-${n}`, title: l.title, teaches: l.teaches, how: l.how, needs: l.optional ? 'airpods' : 'camera', optional: l.optional, xp: l.xp,
      spec, because: l.because, pass: l.pass, tries: l.sets * l.reps, ...(l.warmUp ? { warmUp: l.warmUp } : {}), minutes: minutesFor(spec, l.warmUp),
      place: airpods.place, placeWhy: airpods.why, card: fact ? cardFor(fact, n) : null, skill: l.skill, ...(study ? { study } : {}),
    });
  };

  // Every skill once, then the most important ones again, a bit harder.
  const again = whole ? taught.filter(own).slice(0, taught.length < 5 && player === 'athlete' && !care.hurts ? 2 : taught.length === 3 ? 2 : 1) : [];
  [...taught, ...again].forEach((skill, i) => {
    const s = skillOf(skill);
    const second = i >= taught.length;
    const on = s.exercise ?? exercise, rule = ruleFor(skill, start + ((end - start) * Math.min(i, 7)) / 8, 100, second);
    const reps = isJump(on) ? within(raw.reps, 3, 5, 3) : player === 'beginner' || care.hurts ? 3 : within(raw.reps, 3, 8, 5);
    add({
      skill, exercise: on, title: WORDS[skill].names[second ? 1 : 0], teaches: s.teaches, how: s.how, why: s.why,
      rules: [rule], facts: s.facts, sets: 1, reps, xp: 20, optional: !!s.needsAirpods,
      because: second ? 'You know this one by now, so the bar is a little higher.' : look(saw, exercise, skill, rule.value).because ?? (care.hurts ? null : line(raw.reasons?.[raw.skills?.indexOf(skill) ?? -1], 110)) ?? s.why,
      pass: passFor(skill, on, reps), ...(second ? {} : { warmUp: WORDS[skill].warmUp }),
    });
  });

  if (whole) {
    const test = { ...TEST[exercise], ...(care.hurts ? GENTLE_TEST : {}) };
    const a = taught.find(own)!, b = taught.find((t) => own(t) && skillOf(t).metric !== skillOf(a).metric)!;
    const [low, high] = jump ? [2, 5] : [3, care.hurts ? 6 : 12];
    const wanted = Number.isFinite(raw.testReps) ? Math.round(raw.testReps!) : 0;
    const reps = Math.min(high, Math.max(low, wanted));
    if (reps !== wanted) fixes.push(`test reps ${wanted} to ${reps}`);
    asked.delete(TEST[exercise].fact);
    add({
      skill: a, exercise, title: test.title, teaches: test.teaches, how: test.how, why: `${skillOf(a).teaches}, and ${skillOf(b).teaches.toLowerCase()}.`,
      rules: [ruleFor(a, end, 60), ruleFor(b, end, 40)], facts: [TEST[exercise].fact],
      because: firstCm ? `You started at ${show(firstCm, exercise)}. Now all of it, in one jump.` : `Everything you learned, in one ${jump ? 'jump' : 'set'}.`,
      pass: firstCm ? `${exercise === 'broadjump' ? 'Further' : 'Higher'} than ${show(firstCm, exercise)}, your best in the first look` : `Half of them or more with ${WORDS[a].good}, and with ${WORDS[b].good}`,
      sets: care.hurts || player === 'beginner' || (jump && player !== 'athlete') ? 1 : 2, reps, xp: 40, optional: false,
    });
    for (const l of lessons) GameSpec.parse(l.spec);
  }

  // Seen: Astra named something in the first look. Measured: only our numbers.
  const basis = !saw ? 'goal' : saw.jumps.some((j) => j.note?.clear) ? 'seen' : firstCm || saw.jumps.some((j) => Object.values(j.numbers).some((v) => v !== null)) ? 'measured' : 'goal';
  const now = lessons.find((l) => !l.optional), alone = basis === 'goal' && !care.hurts ? `This comes from your goal alone, because nobody has seen you ${jump ? 'jump' : 'move'} yet.` : '';
  const title = cleanTitle(raw.title);
  if (whole && !title) fixes.push(`title "${raw.title ?? ''}"`);
  return {
    fixes,
    path: {
      id, goal, exercise, lessons, source, ...(note ? { note } : {}), ...(named.length ? { evidence: named } : {}),
      title: care.hurts ? 'Small and easy' : title ?? TEST[exercise].name,
      why: [whyFor(goal, exercise, taught, care), habit(named), whole ? alone : ''].filter(Boolean).join(' '),
      ...(whole ? {
        basis, firstCm, goalLine: care.hurts ? 'Small, slow and easy' : goalLine(goal, exercise, firstCm, lessons.at(-1)!.spec.repsPerSet), done: [],
        next: now ? { lesson: now.id, because: now.because!, minutes: now.minutes! } : null,
      } : {}),
    },
  };
}

/** Sentence case, no promises about health, no longer than a heading. Null when it cannot be used. */
export function cleanTitle(title: string | undefined): string | null {
  const t = (title ?? '').replace(/[^\p{L}\p{N}', -]/gu, '').replace(/^[\s,]+|[\s,]+$/g, '').replace(/\bpush ?ups?\b/gi, (m) => (/s$/i.test(m) ? 'push-ups' : 'push-up')).trim();
  if (t.length < 3 || t.length > 32) return null;
  if (/safe|heal|injur|pain|protect|prevent|cure|therap|doctor/i.test(t) || /[a-z][A-Z]/.test(t)) return null;
  return t[0]!.toUpperCase() + t.slice(1).toLowerCase();
}
