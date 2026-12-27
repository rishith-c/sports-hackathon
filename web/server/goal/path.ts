import { z } from 'zod';
import { EXERCISES, type Exercise, GameSpec, isJump, PLACES, type Rule } from '../../src/contract';
import { evidenceOf, isEvidence } from '../know/evidence';
import { studyFor } from '../know/find';
import { findMove, type MoveId, MOVES, rulesFor } from '../../src/moves/library';
import type { Move } from '../../src/moves/move';
import { FACTS, type Fact, type FactId } from './questions';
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
  id: z.string(), title: z.string(), teaches: z.string(), how: z.array(z.string()), needs: z.enum(['camera', 'airpods']), optional: z.boolean(), xp: z.number(), spec: GameSpec,
  place: z.enum(PLACES), placeWhy: z.string(), card: Card.nullable(),
  /** What it teaches, as the id in skills.ts, or the id of its move. */
  skill: z.string(),
  /** The study behind it, for one quiet line: "Why: {why}, study from {year}", which opens link. Missing on paths from before, and when nobody studied it. */
  study: z.object({ id: z.string(), why: z.string(), year: z.number(), link: z.string() }).optional(),
  /** A lesson for one of the other movements the camera can count. The page looks it up: GameSpec cannot carry it. */
  move: z.enum(Object.keys(MOVES) as [MoveId, ...MoveId[]]).optional(),
  // Missing on paths from before 14:40 on 2026-12-27.
  /** One sentence that points at the player's own jump. Without a first look it gives the reason of the lesson, and never pretends to have seen one. */
  because: z.string().optional(),
  /** What counts as passed, in plain words. The same as one star. Missing on lessons for another movement. */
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
  /** Astra can request a rep count, rest and studies. */
  reps?: number;
  restSeconds?: number;
  evidence?: string[];
  /** Other movements for the same goal. Left out by the Mac program, which only knows the skills. Reps are seconds for a hold. */
  moves?: { move?: string; reps?: number; title?: string }[];
}

type Player = 'beginner' | 'regular' | 'athlete';

/** Where on the road from `easy` (0) to `hard` (1) the first lesson and the test sit. */
const ROAD: Record<Player | 'gentle', [number, number]> = {
  gentle: [0, 0.1], beginner: [0, 0.3], regular: [0.15, 0.55], athlete: [0.35, 0.85],
};

const TEST: Record<string, { title: string; teaches: string; how: string[]; fact: FactId; name: string }> = {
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

const MEASURED = /jump|leap|\bhop|dunk|vertical|\bland(ing|ings)?\b|bounc|squat|push.?ups?\b|press.?ups?\b|\blegs?\b|thigh|quads\b|glute|\bbum\b|\bbutt\b|chest|\bpecs?\b|\barms?\b|triceps/i;

/** The goal's own words about the player count more than the AI's guess. The AI called nearly everyone an athlete. */
export const playerIn = (goal: string): Player | null =>
  /\b(first|beginner|never|new to|start(ing)?|can'?t (even )?do)\b/i.test(goal) ? 'beginner' : /\b(athlete|pro|elite|varsity|advanced|compet\w+)\b/i.test(goal) ? 'athlete' : null;

/** Sports the camera cannot follow, but that the movement on the path really trains for. */
const TRAINS: { goal: RegExp; exercise: Exercise; why: string }[] = [
  { goal: /marathon|\brun|\bjog|\b\d+ ?k\b|\bmiles?\b|cycl|\bbik(e|ing)|\bhik(e|ing)|\bski/i, exercise: 'squat', why: 'The camera cannot follow you outside, so this trains your legs for it.' },
  { goal: /swim|box|punch|throw|climb|row(ing)?\b|tennis/i, exercise: 'pushup', why: 'This trains your arms, chest and core for it.' },
];
const trains = (goal: string, exercise: Exercise) => TRAINS.find((t) => t.exercise === exercise && t.goal.test(goal))?.why;
/** True when the goal is about something else, and the path is only the closest thing. */
const noPathFor = (goal: string, exercise: Exercise) => !!goal && !MEASURED.test(goal) && !trains(goal, exercise);
/** About the body and not about a sport, so a whole routine of movements is just what was asked for. */
const BODY = /\bcore\b|\babs\b|six.?pack|strong|strength|\bfit(ter|ness)?\b|in shape|muscle|toned?\b|posture|balance|stamina|endurance|flexib|mobil|work ?out|\bback\b|\bhips?\b/i;

/** Words that name a sport, where one of them also names a move: "dunk a basketball" is about jumping, not shooting. */
const SPORT = /\b(dunk|punch|box(er|ing)?\b)/i;
/** The movement the goal asks for by name, when it is not one of the four with their own lessons. The path starts and ends with it. */
export function leadFor(goal: string): MoveId | null {
  const found = careFor(goal).hurts || SPORT.test(goal) ? null : findMove(goal);
  return found?.as === 'move' && found.id !== 'pushup' && found.id !== 'squat' ? found.id : null;
}
const LEG_MOVES: readonly MoveId[] = ['squat', 'lunge', 'glutebridge', 'wallsit', 'hinge', 'running', 'jumpingjack'];
/** The movement with its own lessons that fits best around the one that was asked for. */
export const besides = (lead: MoveId): 'squat' | 'pushup' => (LEG_MOVES.includes(lead) ? 'squat' : 'pushup');

/** Not everyone has a bar at home, and a basketball shot only helps basketball. */
const BAR = /\b(bars?|pull.?ups?|chin.?ups?|gym|hang(s|ing)?|dips?|calisthenics)\b/i;
const ONLY_FOR: Partial<Record<MoveId, RegExp>> = { pullup: BAR, deadhang: BAR, hangingraise: BAR, dip: /\bdips?\b|\bgym\b|calisthenics|parallel bars/i, shot: /basket|hoop|\bshots?\b|shoot|free throw|layup|dunk/i };
/** What a beginner does first when the movement they asked for is too hard for lesson one. */
const EASIER: Partial<Record<MoveId, MoveId>> = { pullup: 'deadhang', hangingraise: 'deadhang', dip: 'pushup' };
const ARM_MOVES: readonly MoveId[] = ['pushup', 'dip', 'pullup', 'deadhang', 'bicepscurl', 'shoulderpress', 'lateralraise', 'throw', 'shot'];
const part = (id: MoveId) => (LEG_MOVES.includes(id) ? 'legs' : ARM_MOVES.includes(id) ? 'arms' : 'middle');
/** For when the AI left a part of the body out, or too few of its choices can be used. */
const MORE: MoveId[] = ['plank', 'lunge', 'shoulderpress', 'sideplank', 'glutebridge', 'jumpingjack'];
/** As many lessons as fit next to each other on the path screen. The first and the test of a named movement are part of it. */
const MOST = 12;
const MIN_MOVES = 3;

/** One rep of a hold is five seconds, and one of a cycle is a left and a right step. */
const HOLD_SECONDS = 5;
const quick = (m: Move) => m.kind === 'cycle' || m === MOVES.jumpingjack;
function repsFor(id: MoveId, wanted: number | undefined, player: Player, most = false): number {
  const m: Move = MOVES[id], easy = player === 'beginner';
  const [low, high] = m.kind === 'hold' ? [3, most ? 24 : easy ? 6 : 12] : quick(m) ? [10, most || !easy ? 30 : 20]
    : m.position === 'hanging' ? [most && easy ? 1 : 2, most ? 20 : easy ? 3 : 8] : [easy ? 3 : 5, most ? 30 : easy ? 6 : 12];
  const n = Number.isFinite(wanted) ? Math.round(wanted! / (m.kind === 'hold' ? HOLD_SECONDS : 1)) : low!;
  return Math.min(high!, Math.max(low!, n));
}
/** The number of reps in "10 pull-ups", and not the one in "by 6 pm" or "in 3 weeks". */
const numberIn = (goal: string) => Number(/\b(\d{1,2})\b(?! ?(kg|kilos?|lbs?|pounds?|cm|km|k\b|miles?|days?|weeks?|months?|years?|%|am\b|pm\b|min|sec))/i.exec(goal)?.[1]) || undefined;
/** "Hold a plank for 2 minutes" is 120. */
function secondsIn(goal: string): number | undefined {
  const [, n, unit] = /\b(\d+|an?|one|two|three)[ -]*(min|sec)/i.exec(goal) ?? [];
  if (!n) return undefined;
  return (Number(n) || { two: 2, three: 3 }[n.toLowerCase()] || 1) * (/min/i.test(unit!) ? 60 : 1);
}

/** Movements this path cannot use: the player has no bar, or they are already in it. */
export function without(goal: string, already: readonly unknown[] = [leadFor(goal)]): MoveId[] {
  return (Object.keys(MOVES) as MoveId[]).filter((id) => already.includes(id) || !(ONLY_FOR[id]?.test(goal) ?? true));
}

/** The AI's other movements that can be used here, each one once, and something for the legs, the middle and the arms. */
function movesFrom(raw: RawPath, goal: string, already: (Exercise | MoveId | null)[], most: number, whole: boolean, fixes: string[]) {
  const out: { id: MoveId; reps?: number; title?: string }[] = [];
  const not = without(goal, already), fits = (id: string): id is MoveId => Object.hasOwn(MOVES, id) && !not.includes(id as MoveId) && !out.some((o) => o.id === id);
  for (const m of raw.moves ?? []) {
    if (out.length >= most) break;
    if (typeof m?.move === 'string' && fits(m.move)) out.push({ id: m.move, reps: m.reps, title: m.title });
    else fixes.push(`dropped move ${m?.move}`);
  }
  // The skills of a squat or a jump are for the legs, those of a push-up for the arms.
  const has = new Set([...out.map((o) => part(o.id)), ...already.filter((a) => a !== null).map((a) => (isJump(a as Exercise) ? 'legs' : part(a as MoveId)))]);
  if (whole) for (const id of MORE) if (out.length < most && (out.length < MIN_MOVES || !has.has(part(id))) && fits(id)) { out.push({ id }); has.add(part(id)); fixes.push(`added move ${id}`); }
  return out;
}

const listed = (ids: MoveId[]) => ids.map((id) => MOVES[id].name.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');

/** How the path helps, in words written here, because it is also where the honest part is said. */
function whyFor(goal: string, exercise: Exercise, taught: SkillId[], care: Care, moves: MoveId[], lead: { first: MoveId; last: MoveId } | null): string {
  if (care.hurts) return 'Ask a doctor or physio before you start, and stop if it hurts. This path is small and slow on purpose, so there are no jumps in it.';
  const learn = taught.slice(0, 2).map((id) => skillOf(id).teaches.toLowerCase()).join(', then to '), other = moves.length ? `, with lessons for the ${listed(moves)} in between` : '';
  if (lead) return `${lead.first === lead.last ? `It starts and ends with the ${listed([lead.last])}` : `It starts with the ${listed([lead.first])} and ends with the ${listed([lead.last])}`}. On the way you learn to ${learn}${other}.`;
  const plan = `${moves.length ? 'You' : 'First you'} learn to ${learn}${other}. ${isJump(exercise) ? 'It ends with your best jump.' : 'It ends with one full set.'}`;
  if (/long jump|triple jump/i.test(goal)) return `This trains a standing jump, without the run-up. ${plan}`;
  if (!MEASURED.test(goal) && trains(goal, exercise)) return `${trains(goal, exercise)} ${plan}`;
  const found = moves.length ? findMove(goal) : null;
  if (found?.as === 'no') return `${found.why} ${plan}`;
  if (!noPathFor(goal, exercise)) return plan;
  if (!moves.length) return `There is no path for that one, so this is the closest we have. ${plan}`;
  if (/weight|\bfat\b|\bslim|calorie/i.test(goal)) return `The camera cannot weigh you, so this gets your whole body moving instead. ${plan}`;
  return BODY.test(goal) ? plan : `The camera cannot judge that one itself, so this trains your body for it. ${plan}`;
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
/** Our own estimate: half a minute to read, the warm-up, and 20 s for a jump or 6 s for a rep. */
export const minutesFor = (spec: GameSpec, warmUp?: string) =>
  Math.max(1, Math.round((30 + (warmUp ? 40 : 0) + spec.sets * spec.repsPerSet * (isJump(spec.exercise) ? 20 : 6) + (spec.sets - 1) * spec.restSeconds) / 60));

const isSkill = (id: string): id is SkillId => Object.hasOwn(SKILLS, id);

export interface Built { path: GoalPath; /** What had to be put right, for the test. */ fixes: string[] }

/**
 * Builds the path. While the AI is still writing (`whole` false) it returns only lessons that will not change any more.
 * Null until there is something to show, or when the AI ignored that the player is in pain.
 * With `includeLead` false, a movement in the goal gets no lessons of its own.
 */
export function buildPath(raw: RawPath, goal: string, id: string, whole: boolean, source: GoalPath['source'] = 'on-device-ai', note?: string, looked: Saw | null = null, includeLead = true): Built | null {
  const fixes: string[] = [];
  const exercise = raw.exercise as Exercise;
  if (!EXERCISES.includes(exercise) || !TAUGHT[exercise].length) return null;
  const care = careFor(goal);
  if (care.exercise && exercise !== care.exercise) return null;
  // The first look can only speak for its own movement. It can still change the order, so nothing is shown before the end.
  const saw = looked?.exercise === exercise && !care.hurts ? looked : null;
  if (saw && !whole) return null;

  const allowed: SkillId[] = care.hurts ? GENTLE[exercise]! : TAUGHT[exercise];
  const player: Player = playerIn(goal) ?? (raw.player === 'beginner' ? 'beginner' : 'regular');
  const lead = includeLead ? leadFor(goal) : null, first = lead && ((player === 'beginner' && EASIER[lead]) || lead);
  // Other movements share the path with the skills, half and half.
  const mixed = !care.hurts && !!raw.moves?.length, room = (MOST - (lead ? 2 : 1)) / 2;
  const others = mixed ? movesFrom(raw, goal, [exercise, lead, first], Math.min(5, Math.ceil(room)), whole, fixes) : [];
  const most = mixed ? Math.min(5, Math.floor(room)) : 5;

  let taught: SkillId[] = [];
  for (const s of raw.skills ?? []) {
    if (!isSkill(s) || !allowed.includes(s)) fixes.push(`dropped ${s}`);
    else if (taught.includes(s)) fixes.push(`dropped second ${s}`);
    else if (taught.some((t) => opposite(t, s))) fixes.push(`dropped opposite ${s}`);
    else if (taught.length < most) taught.push(s);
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

  const addMove = (move: MoveId, reps: number, more: { title?: string; teaches?: string; xp?: number; because?: string } = {}) => {
    const m: Move = MOVES[move], title = more.title ?? m.name, seconds = m.kind === 'hold' ? `${reps * HOLD_SECONDS} seconds` : '';
    // The screen counts reps, so a hold says here how long it is.
    const teaches = more.teaches ?? (title !== m.name ? m.name : seconds ? 'Hold it still' : 'Learn it slowly first');
    const because = more.because ?? `Your ${{ legs: 'legs', arms: 'arms', middle: 'back and stomach' }[part(move)]} get their turn too.`;
    const spec: GameSpec = {
      title, goal, exercise: m.position === 'faceDown' || m.joint === 'elbow' || m.straight ? 'pushup' : 'squat', sets: 1, repsPerSet: reps,
      restSeconds: 30, rules: rulesFor(m), why: because, airpods: 'ears',
    };
    lessons.push({
      id: `${id}-${lessons.length + 1}`, title, teaches: seconds ? `${teaches}, ${seconds}` : teaches, how: m.how.slice(0, 3), needs: 'camera', optional: false, xp: more.xp ?? 20,
      spec, because, tries: reps, minutes: minutesFor(spec),
      place: 'ears', placeWhy: 'Keep both in, so you hear the coach. The camera measures this one.', card: null, skill: move, move,
    });
  };

  if (first) addMove(first, repsFor(first, undefined, player), { because: first === lead ? 'This is the one you asked for.' : `This comes before your first ${MOVES[lead!].name.toLowerCase()}.` });
  // Every skill once, then the most important ones again, a bit harder. The other movements come in between, and then there is enough.
  const again = whole && !mixed ? taught.filter(own).slice(0, taught.length < 5 && player === 'athlete' && !care.hurts ? 2 : taught.length === 3 ? 2 : 1) : [];
  const teach = (skill: SkillId, i: number) => {
    const s = skillOf(skill);
    const second = i >= taught.length;
    const on = s.exercise ?? exercise, rule = ruleFor(skill, start + ((end - start) * Math.min(i, 7)) / 8, 100, second);
    const reps = isJump(on) ? within(raw.reps, 3, 5, 3) : player === 'beginner' || care.hurts ? 3 : within(raw.reps, 3, 8, 5);
    add({
      skill, exercise: on, title: WORDS[skill].names[second ? 1 : 0], teaches: s.teaches, how: s.how, why: s.why,
      rules: [rule], facts: s.facts, sets: 1, reps, xp: 20, optional: !!s.needsAirpods,
      because: second ? 'You know this one by now, so the bar is a little higher.' : look(saw, exercise, skill, rule.value).because ?? s.why,
      pass: passFor(skill, on, reps), ...(second ? {} : { warmUp: WORDS[skill].warmUp }),
    });
  };
  const steps = [...taught, ...again], titles = new Set<string>();
  // More skills may still be on their way. Then the path stops at the first gap, so that no lesson changes its place.
  const waiting = !whole && mixed;
  for (let i = 0; i < Math.max(steps.length, others.length); i++) {
    if (steps[i]) teach(steps[i]!, i);
    else if (waiting) break;
    const other = others[i];
    if (other) {
      const own = cleanTitle(other.title), title = own && !titles.has(own) ? own : MOVES[other.id].name;
      titles.add(title);
      addMove(other.id, repsFor(other.id, other.reps, player), { title });
    } else if (waiting) break;
  }

  if (whole) {
    const test = { ...TEST[exercise], ...(care.hurts ? GENTLE_TEST : {}) };
    const a = taught.find(own)!, b = taught.find((t) => own(t) && skillOf(t).metric !== skillOf(a).metric)!;
    const [low, high] = jump ? [2, 5] : [3, care.hurts ? 6 : 12];
    const wanted = Number.isFinite(raw.testReps) ? Math.round(raw.testReps!) : 0;
    const reps = Math.min(high, Math.max(low, wanted));
    if (reps !== wanted) fixes.push(`test reps ${wanted} to ${reps}`);
    asked.delete(TEST[exercise].fact);
    if (lead) {
      const m: Move = MOVES[lead], hold = m.kind === 'hold';
      addMove(lead, repsFor(lead, hold ? secondsIn(goal) ?? (player === 'beginner' ? 20 : 30) : numberIn(goal) ?? (player === 'beginner' ? 1 : raw.testReps), player, true), {
        title: hold ? `Your longest ${m.name.toLowerCase()}` : 'The full set', teaches: hold ? 'One long hold' : 'Everything so far, in one set', xp: 40, because: 'Everything you learned, in one set.',
      });
    } else add({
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
      // The AI called a path of squats "Hold a plank steady", so its title only counts when the goal is one we can train.
      title: care.hurts ? 'Small and easy' : lead ? (title && !/push-up|squat|jump/i.test(title) ? title : MOVES[lead].name)
        : !noPathFor(goal, exercise) ? title ?? TEST[exercise].name : others.length ? title ?? 'Whole body routine' : TEST[exercise].name,
      why: [whyFor(goal, exercise, taught, care, others.map((o) => o.id), first && lead ? { first, last: lead } : null), habit(named), whole ? alone : ''].filter(Boolean).join(' '),
      ...(whole ? {
        basis, firstCm, done: [],
        goalLine: care.hurts ? 'Small, slow and easy' : lead ? `${lessons.at(-1)!.title}: ${MOVES[lead].kind === 'hold' ? `${lessons.at(-1)!.spec.repsPerSet * HOLD_SECONDS} seconds` : `${lessons.at(-1)!.spec.repsPerSet} good ones`}` : goalLine(goal, exercise, firstCm, lessons.at(-1)!.spec.repsPerSet),
        next: now ? { lesson: now.id, because: now.because!, minutes: now.minutes! } : null,
      } : {}),
    },
  };
}

/** Sentence case, no promises about health, no longer than a heading. Null when it cannot be used. */
export function cleanTitle(title: string | undefined): string | null {
  const t = (title ?? '').replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\bpush ?ups?\b/gi, (m) => (/s$/i.test(m) ? 'push-ups' : 'push-up')).trim();
  if (t.length < 3 || t.length > 32) return null;
  if (/safe|heal|injur|pain|protect|prevent|cure|therap|doctor|heart|burn|\bfat\b|weight|calorie/i.test(t) || /[a-z][A-Z]/.test(t)) return null;
  return t[0]!.toUpperCase() + t.slice(1).toLowerCase();
}
