import type { CoachNote, Exercise, GameSpec, Rep, Rule } from '../../../web/src/contract';
import { GameSpec as Spec, isJump } from '../../../web/src/contract';
import type { GoalPath, PathLesson, QuizCard } from '../flow/types';
import { FACTS, type Fact, type FactId } from './questions';
import { cueText, GENTLE, skillOf, SKILLS, TAUGHT, type SkillId } from './skills';

/**
 * Makes the lessons of a path from the few things the AI chose. Used for the AI's paths and for the saved ones, so every
 * path is checked the same way. No native code here.
 */

/** What the AI chose, from modules/goal-ai. Nothing in it is trusted. */
export interface RawPath {
  player?: string;
  exercise?: string;
  skills?: string[];
  testReps?: number;
  title?: string;
}

type Player = 'beginner' | 'regular' | 'athlete';

/** Where on the road from `easy` (0) to `hard` (1) the first lesson and the test sit. */
const ROAD: Record<Player | 'gentle', [number, number]> = {
  gentle: [0, 0.1], beginner: [0, 0.3], regular: [0.15, 0.55], athlete: [0.35, 0.85],
};

const TEST: Record<string, { title: string; teaches: string; how: string[]; fact: FactId; name: string }> = {
  broadjump: { title: 'Your longest jump', teaches: 'Everything so far, in one jump', how: ['Swing, push, land.', 'Give it all you have.'], fact: 'broad-heels', name: 'Jump further' },
  highjump: { title: 'Your highest jump', teaches: 'Everything so far, in one jump', how: ['Dip, push, reach.', 'Give it all you have.'], fact: 'flight-time', name: 'Jump higher' },
  squat: { title: 'The full set', teaches: 'Everything so far, in one set', how: ['Same squat, every time.', 'Every good one scores.'], fact: 'squat-muscles', name: 'Stronger legs' },
  pushup: { title: 'The full set', teaches: 'Everything so far, in one set', how: ['Same push-up, every time.', 'Every good one scores.'], fact: 'pushup-muscles', name: 'Better push-ups' },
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

/** How the path helps, in words written here, because it is also where the honest part is said. */
function whyFor(goal: string, exercise: Exercise, taught: SkillId[], care: Care): string {
  if (care.hurts) return 'Ask a doctor or physio before you start, and stop if it hurts. This path is small and slow on purpose, so there are no jumps in it.';
  const first = taught.slice(0, 2).map((id) => skillOf(id).teaches.toLowerCase());
  const plan = `First you learn to ${first.join(', then to ')}. ${isJump(exercise) ? 'It ends with your best jump.' : 'It ends with one full set.'}`;
  if (/long jump|triple jump/i.test(goal)) return `This trains a standing jump, without the run-up. ${plan}`;
  if (goal && !MEASURED.test(goal)) return `We can't measure that one, so this is the closest we can get. ${plan}`;
  return plan;
}

const round = (v: number, metric: Rule['metric']) =>
  metric === 'shake' ? Math.round(v * 100) / 100 : metric === 'downMs' || metric === 'upMs' ? Math.round(v / 100) * 100 : Math.round(v);

function ruleFor(id: SkillId, road: number, points: number, second = false): Rule {
  const s = skillOf(id);
  const cue = (second && s.cues[1]) || s.cues[0];
  return { metric: s.metric, is: s.is, value: round(s.easy + (s.hard - s.easy) * road, s.metric), cue: cueText(cue), points };
}

/** The right answer moves with the lesson number, and is the same every time that lesson is shown. */
function cardFor(id: FactId, n: number): QuizCard {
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
const isSkill = (id: string): id is SkillId => id in SKILLS;

export interface Built { path: GoalPath; /** What had to be put right, for the test. */ fixes: string[] }

/**
 * Builds the path. While the AI is still writing (`whole` false) it returns only lessons that will not change any more.
 * Null until there is something to show, or when the AI ignored that the player is in pain.
 */
export function buildPath(raw: RawPath, goal: string, id: string, whole: boolean, source: GoalPath['source'] = 'on-device-ai', note?: string): Built | null {
  const fixes: string[] = [];
  const exercise = raw.exercise as Exercise;
  if (!TAUGHT[exercise]?.length) return null;
  const care = careFor(goal);
  if (care.exercise && exercise !== care.exercise) return null;

  const allowed: SkillId[] = care.hurts ? GENTLE[exercise]! : TAUGHT[exercise];
  const taught: SkillId[] = [];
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
  const jump = isJump(exercise);
  const lessons: PathLesson[] = [];
  // No question comes up twice in a path. The one for the test is kept for the test.
  const asked = new Set<FactId>([TEST[exercise].fact]);
  const add = (l: { skill: SkillId; title: string; teaches: string; how: string[]; why: string; rules: Rule[]; facts: (FactId | undefined)[]; sets: number; reps: number; xp: number; optional: boolean; exercise: Exercise }) => {
    const n = lessons.length + 1;
    const { airpods } = skillOf(l.skill);
    const fact = l.facts.find((f) => f && !asked.has(f));
    if (fact) asked.add(fact);
    lessons.push({
      id: `${id}-${n}`, title: l.title, teaches: l.teaches, how: l.how, needs: l.optional ? 'airpods' : 'camera', optional: l.optional, xp: l.xp,
      spec: {
        title: l.title, goal, exercise: l.exercise, sets: l.sets, repsPerSet: l.reps,
        restSeconds: care.hurts ? 60 : isJump(l.exercise) ? 45 : 30, rules: l.rules, why: l.why, airpods: airpods.place,
      },
      place: airpods.place, placeWhy: airpods.why, card: fact ? cardFor(fact, n) : null, skill: l.skill,
    });
  };

  // Every skill once, then the most important ones again, a bit harder.
  const again = whole ? taught.filter(own).slice(0, player === 'athlete' && !care.hurts ? 2 : taught.length === 3 ? 2 : 1) : [];
  [...taught, ...again].forEach((skill, i) => {
    const s = skillOf(skill);
    const second = i >= taught.length;
    const on = s.exercise ?? exercise;
    add({
      skill, exercise: on, title: s.titles[second ? 1 : 0], teaches: s.teaches, how: s.how, why: s.why,
      rules: [ruleFor(skill, start + ((end - start) * Math.min(i, 7)) / 8, 100, second)],
      facts: s.facts, sets: 1,
      reps: isJump(on) ? 3 : player === 'beginner' || care.hurts ? 3 : 5, xp: 20, optional: !!s.needsAirpods,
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
      sets: care.hurts || player === 'beginner' || (jump && player !== 'athlete') ? 1 : 2, reps, xp: 40, optional: false,
    });
    for (const l of lessons) Spec.parse(l.spec);
  }

  const title = cleanTitle(raw.title);
  if (whole && !title) fixes.push(`title "${raw.title ?? ''}"`);
  return {
    fixes,
    path: {
      id, goal, exercise, lessons, source, ...(note ? { note } : {}),
      title: care.hurts ? 'Small and easy' : title ?? TEST[exercise].name,
      why: whyFor(goal, exercise, taught, care),
    },
  };
}

/** Sentence case, no promises about health, no longer than a heading. Null when it cannot be used. */
export function cleanTitle(title: string | undefined): string | null {
  const t = (title ?? '').replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\bpush ?ups?\b/gi, (m) => (/s$/i.test(m) ? 'push-ups' : 'push-up')).trim();
  if (t.length < 3 || t.length > 32) return null;
  if (/safe|heal|injur|pain|protect|prevent|cure|therap|doctor/i.test(t) || /[a-z][A-Z]/.test(t)) return null;
  return t[0]!.toUpperCase() + t.slice(1).toLowerCase();
}

/** The skill a coach's words are about, or null. Apple's model was tried for this: it got 3 of 10 right. */
export function skillInWords(words: string, exercise: Exercise): SkillId | null {
  const find = (list: [RegExp, SkillId][]) => list.find(([re]) => re.test(words))?.[1] ?? null;
  if (isJump(exercise)) {
    return find([
      [/\barms?\b|\bswing/i, 'arms'],
      [/\bland/i, 'landing'],
      ...(exercise === 'broadjump' ? [[/forward|\bout\b|(not|less) up|too (high|steep)|flatter/i, 'angle'] as [RegExp, SkillId]] : []),
      [/too deep|(less|shorter|quicker) (deep|dip)|\bwait|pause|one move/i, 'quickDip'],
      [/straighten|legs (are )?straight|straight legs|still bent|extend|finish/i, 'legs'],
      [/\bdip|deeper|\blower|crouch/i, 'dip'],
    ]);
  }
  if (exercise === 'squat') return find([[/wobbl|stead|balance/i, 'squatSteady'], [/\bdeep|\blower/i, 'squatDeep'], [/slow|drop|seconds/i, 'squatSlow'], [/fast|power|explo/i, 'squatFast']]);
  return find([[/\bhead|\bneck|\bnod/i, 'pushHead'], [/\bhips?\b|\bline\b|\bsag|\blevel/i, 'pushLine'], [/\bdeep|\blower/i, 'pushDeep'], [/slow|drop|seconds/i, 'pushSlow'], [/fast|power|explo/i, 'pushFast']]);
}

/**
 * The same game, changed for the one thing the coach saw. The limit sits one step past what the player last did, so it can
 * be reached on the next try. The rule that mattered most stays as the second one.
 */
export function nextGame(spec: GameSpec, note: CoachNote, reps: Rep[]): GameSpec {
  const fix = note.clear ? skillInWords(`${note.fix} ${note.cue}`, spec.exercise) : null;
  if (!fix) return spec;
  const s = skillOf(fix);
  const old = spec.rules.find((r) => r.metric === s.metric);
  const rule = ruleFor(fix, 0.4, 60, !!old);
  const last = [...reps].reverse().find((r) => r[s.metric] != null)?.[s.metric];
  if (last != null) {
    const step = last + (s.hard - s.easy) * 0.2;
    const [lo, hi] = s.easy < s.hard ? [s.easy, s.hard] : [s.hard, s.easy];
    rule.value = round(Math.min(hi, Math.max(lo, step)), s.metric);
  }
  const rest = spec.rules.filter((r) => r.metric !== s.metric).sort((a, b) => b.points - a.points)[0];
  if (!rest) rule.points = 100;
  return { ...spec, rules: rest ? [rule, { ...rest, points: 40 }] : [rule], airpods: s.airpods.place };
}
