import { isJump, type Exercise, type GameSpec, type JumpClip, type Place, type Rep, type RepMetrics, type Rule } from '../../../web/src/contract';
import { dayOf, type Earned, type Progress } from '../../../web/src/learn';
import type { DayBest, GoalPath, Verdict } from '../flow/types';

/** Turns rules and measurements into plain words. No React here, so it can be tested alone. */

export type Metric = keyof RepMetrics;
type RuleLike = Pick<Rule, 'metric' | 'is' | 'value'>;

/** A number with its unit. `spoken` is for VoiceOver. */
export function amount(metric: Metric, v: number): { text: string; spoken: string } {
  switch (metric) {
    case 'downMs': case 'upMs': case 'flightMs': {
      const s = (v / 1000).toFixed(2);
      return { text: `${s} s`, spoken: `${s} seconds` };
    }
    case 'shake': return { text: `${v.toFixed(2)} g`, spoken: `${v.toFixed(2)} g` };
    case 'impact': return { text: `${v.toFixed(1)} g`, spoken: `${v.toFixed(1)} g` };
    case 'heightCm': case 'distanceCm': return { text: `${Math.round(v)} cm`, spoken: `${Math.round(v)} centimetres` };
    default: return { text: `${Math.round(v)}°`, spoken: `${Math.round(v)} degrees` };
  }
}

const NAMES: Record<Exercise, { title: string; one: string }> = {
  broadjump: { title: 'Broad jump', one: 'jump' },
  highjump: { title: 'High jump', one: 'jump' },
  pushup: { title: 'Push-ups', one: 'push-up' },
  squat: { title: 'Squats', one: 'squat' },
};
export const exerciseName = (e: Exercise) => NAMES[e].title;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Broad jump, 2 rounds of 3 jumps" */
export const shapeWords = (s: Pick<GameSpec, 'exercise' | 'sets' | 'repsPerSet'>) =>
  `${exerciseName(s.exercise)}, ${s.sets === 1 ? '' : `${s.sets} rounds of `}${plural(s.repsPerSet, NAMES[s.exercise].one)}`;

/** "6 jumps", "10 push-ups" */
export const countWords = (s: Pick<GameSpec, 'exercise' | 'sets' | 'repsPerSet'>) => plural(s.sets * s.repsPerSet, NAMES[s.exercise].one);

/** "Jump 2 of 6" */
export function turnWords(spec: GameSpec, done: number): string {
  const all = spec.sets * spec.repsPerSet;
  const one = NAMES[spec.exercise].one;
  return `${one[0]!.toUpperCase()}${one.slice(1)} ${Math.min(done + 1, all)} of ${all}`;
}

/** What a rule asks for, as an instruction. */
export function ruleWords(rule: RuleLike, e: Exercise): string {
  const v = amount(rule.metric, rule.value).text;
  const most = rule.is === 'atMost';
  const joint = e === 'pushup' ? 'elbows' : 'knees';
  switch (rule.metric) {
    case 'lowAngle': return most ? `${isJump(e) ? 'Dip until your knees bend' : `Bend your ${joint}`} to ${v}` : `Keep your ${joint} above ${v}`;
    case 'extendAngle': return most ? `Leave the ground with your legs under ${v}` : `Push until your legs are straight, ${v} or more`;
    case 'armSwing': return most ? `Keep your arm swing under ${v}` : `Swing your arms back at least ${v}`;
    case 'takeoffAngle': return most ? `Take off flatter than ${v}` : `Take off at ${v} or steeper`;
    case 'landAngle': return most ? `Land softly, knees bent to ${v}` : `Land with your knees above ${v}`;
    case 'impact': return most ? `Land lightly, under ${v}` : `Land harder than ${v}`;
    case 'heightCm': return most ? `Stay under ${v} high` : `Get at least ${v} off the ground`;
    case 'distanceCm': return most ? `Stay under ${v}` : `Jump at least ${v}`;
    case 'flightMs': return most ? `Stay in the air under ${v}` : `Stay in the air for ${v}`;
    case 'lineOff': return most ? `Keep your hips within ${v} of a straight line` : `Move your hips at least ${v} off the line`;
    case 'downMs': return most ? `Go down in ${v} or less` : `Take ${v} or more to go down`;
    case 'upMs': return most ? `Come up in ${v} or less` : `Take ${v} or more to come up`;
    case 'shake': return most ? `Stay steady, under ${v} of shake` : `Shake at least ${v}`;
    case 'headTilt': return most ? `Keep your head within ${v}` : `Tilt your head at least ${v}`;
  }
}

/** What happened, in a few words: [met, missed]. */
const SAID: Record<Metric, { atMost: [string, string]; atLeast: [string, string] }> = {
  lowAngle: { atMost: ['Deep enough', 'Not deep enough'], atLeast: ['Not too deep', 'Too deep'] },
  extendAngle: { atMost: ['Legs kept bent', 'Legs too straight'], atLeast: ['Legs fully straight', 'Legs not quite straight'] },
  armSwing: { atMost: ['Small arm swing', 'Arms swung too far'], atLeast: ['Big arm swing', 'Short arm swing'] },
  takeoffAngle: { atMost: ['Low take-off', 'Took off too steep'], atLeast: ['Good take-off angle', 'Took off too flat'] },
  landAngle: { atMost: ['Soft landing', 'Stiff landing'], atLeast: ['Firm landing', 'Sank too low on landing'] },
  impact: { atMost: ['Light landing', 'Heavy landing'], atLeast: ['Strong landing', 'Too light a landing'] },
  heightCm: { atMost: ['Kept it low', 'Higher than asked'], atLeast: ['Reached the height', 'Short of the height'] },
  distanceCm: { atMost: ['Kept it short', 'Further than asked'], atLeast: ['Reached the distance', 'Short of the distance'] },
  flightMs: { atMost: ['Quick off and on', 'Too long in the air'], atLeast: ['Long in the air', 'Not long in the air'] },
  lineOff: { atMost: ['Hips level', 'Hips off the line'], atLeast: ['Hips moved enough', 'Hips moved too little'] },
  downMs: { atMost: ['Quick on the way down', 'Slow on the way down'], atLeast: ['Slow on the way down', 'Too fast on the way down'] },
  upMs: { atMost: ['Quick on the way up', 'Slow on the way up'], atLeast: ['Slow on the way up', 'Too fast on the way up'] },
  shake: { atMost: ['Steady', 'A bit shaky'], atLeast: ['Loose', 'Too stiff'] },
  headTilt: { atMost: ['Head still', 'Head moved'], atLeast: ['Head moved', 'Head too still'] },
};

export interface Finding { metric: Metric; met: boolean; said: string; value: string; spoken: string; goal: string; cue: string }

/** What was measured against each rule. A rule whose sensor saw nothing is left out. */
export function findings(v: Verdict): Finding[] {
  return v.rules.flatMap(({ rule, value, met }) => {
    if (value === null || met === null) return [];
    const a = amount(rule.metric, value);
    return [{
      metric: rule.metric, met, said: SAID[rule.metric][rule.is][met ? 0 : 1], value: a.text, spoken: a.spoken, cue: rule.cue,
      goal: `The goal is ${amount(rule.metric, rule.value).text} or ${rule.is === 'atMost' ? 'less' : 'more'}`,
    }];
  });
}

/** The number a jump is about, and how sure it is. Null when it could not be measured. */
export interface Mark { value: number; unit: 'cm'; what: string; sure: string; spoken: string }

export function markOf(clip: Pick<JumpClip, 'exercise' | 'rep' | 'heightError'>): Mark | null {
  const broad = clip.exercise === 'broadjump';
  const v = broad ? clip.rep.distanceCm : clip.rep.heightCm;
  if (v === null || v === undefined) return null;
  const value = Math.round(v);
  const off = broad || clip.heightError === null ? null : Math.max(1, Math.round(clip.heightError));
  const sure = off !== null ? `Give or take ${off} cm` : broad ? 'Worked out from your own height' : 'Worked out from your time in the air';
  return { value, unit: 'cm', what: broad ? 'far' : 'high', sure, spoken: `${value} centimetres ${broad ? 'far' : 'high'}. ${sure}.` };
}

/** The jump with the biggest number, or null when none was measured. */
export function bestOf(jumps: JumpClip[]): JumpClip | null {
  return jumps.reduce<JumpClip | null>((best, j) => {
    const v = markOf(j)?.value;
    return v === undefined || (best && (markOf(best)?.value ?? 0) >= v) ? best : j;
  }, null);
}

/** What changed from the first measured jump to the last, never more than the measurement can carry. */
export function changeWords(jumps: JumpClip[]): string | null {
  const seen = jumps.filter((j) => markOf(j));
  if (seen.length < 2) return null;
  const a = seen[0]!, z = seen[seen.length - 1]!;
  const more = markOf(z)!.value - markOf(a)!.value;
  const sure = Math.max(a.heightError ?? 0, z.heightError ?? 0, 1);
  const by = `${Math.abs(more)} cm`;
  const broad = a.exercise === 'broadjump';
  if (Math.abs(more) <= sure) return 'Your last jump was about the same as your first.';
  if (more > 0) return `Your last jump went ${by} ${broad ? 'further' : 'higher'} than your first.`;
  return `Your last jump was ${by} ${broad ? 'shorter' : 'lower'} than your first.`;
}

/** Average over the reps where a sensor really saw it. */
export function averageOf(metric: Metric, reps: Rep[]): number | null {
  const seen = reps.flatMap((r) => r[metric] ?? []);
  return seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : null;
}

export const placeWords: Record<Place, { short: string; title: string }> = {
  ears: { short: 'AirPods in your ears', title: 'AirPods in both ears' },
  waist: { short: 'AirPod in your waistband', title: 'One in your ear, one in your waistband' },
  ankle: { short: 'AirPod in your sock', title: 'One in your ear, one in your sock' },
  wrist: { short: 'AirPod at your wrist', title: 'One in your ear, one at your wrist' },
  pocket: { short: 'AirPod in your pocket', title: 'One in your ear, one in your pocket' },
};

/** "Sunday, December 27" */
export const dayWords = (ms: number) => new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/** The headline and the one clear reason on the answer sheet. */
export function answerWords(v: Verdict | null): { tone: 'green' | 'red' | 'court'; title: string; reason: string } {
  const seen = v ? findings(v) : [];
  if (!v || v.right === null || !seen.length) return { tone: 'court', title: 'Could not see that one', reason: 'Nothing was measured this time, so it does not count against you.' };
  if (!v.right) {
    const miss = seen.find((f) => f.metric === v.worst?.metric) ?? seen.find((f) => !f.met)!;
    return { tone: 'red', title: `${miss.cue}`, reason: `${miss.said}: ${miss.value}. ${miss.goal}.` };
  }
  const f = seen[0]!;
  return seen.length > 1 ? { tone: 'green', title: 'All of it, spot on', reason: 'You met every goal on that jump.' } : { tone: 'green', title: `${f.said}!`, reason: `${f.value}. ${f.goal}.` };
}

/** Against the jump before it, never finer than the measurement can carry. */
export function changeFrom(jumps: JumpClip[], jump: JumpClip): string | null {
  const before = jumps.filter((j) => j.rep.n < jump.rep.n && markOf(j)).pop();
  const now = markOf(jump);
  if (!before || !now) return null;
  const more = now.value - markOf(before)!.value;
  const sure = Math.max(before.heightError ?? 0, jump.heightError ?? 0, 1);
  if (Math.abs(more) <= sure) return 'About the same as the last one';
  return `${Math.abs(more)} cm ${jump.exercise === 'broadjump' ? (more > 0 ? 'further' : 'shorter') : more > 0 ? 'higher' : 'lower'} than the last one`;
}

/** The best jump of a lesson against the best before it. The same rule for a new best as in flow. */
export function againstBefore(jump: JumpClip, before: number | null): { isNew: boolean; words: string | null } {
  const now = markOf(jump)?.value;
  if (now === undefined || before === null) return { isNew: false, words: null };
  const more = now - Math.round(before), far = jump.exercise === 'broadjump' ? 'further' : 'higher';
  return more > 0 ? { isNew: true, words: `${more} cm ${far} than your best before` } : { isNew: false, words: `Your best is still ${Math.round(before)} cm` };
}

/** The headline of a finished lesson. It never blames the player. */
export function completeWords(title: string, earned: Earned, opened: string | null): { said: string; more: string } {
  if (!earned.finished) return { said: 'You stopped early', more: 'No stars this time. The lesson is still there when you are.' };
  if (!earned.measured) return { said: 'Nothing was measured', more: 'The camera did not see enough to give stars. That is not on you.' };
  if (!earned.stars) return { said: 'So close', more: 'One good jump more and the star is yours.' };
  return { said: 'Lesson complete', more: opened ? `“${opened}” is open now.` : title };
}

/** Calendar days are plain text such as 2026-12-27, so no time zone can move them. */
const dateOf = (day: string) => new Date(`${day}T12:00:00`);
export function weekOf(days: { day: string; trained: boolean }[]) {
  const last = days.slice(-7);
  return last.map((d, i) => ({
    ...d, today: i === last.length - 1,
    name: dateOf(d.day).toLocaleDateString('en-US', { weekday: 'long' }),
    short: dateOf(d.day).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2),
  }));
}

export function feetWords(cm: number): string {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
}

/** "Dec 27" */
export const shortDay = (day: string) => dateOf(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export interface Cell { n: number; trained: boolean; today: boolean; ahead: boolean }
/** This month as weeks of seven, starting on Sunday. Empty places are null. */
export function monthOf(now: Date, days: string[]): { name: string; trained: number; cells: (Cell | null)[] } {
  const y = now.getFullYear(), m = now.getMonth(), today = now.getDate();
  const head = `${y}-${String(m + 1).padStart(2, '0')}-`;
  const on = new Set(days);
  const cells: (Cell | null)[] = Array.from({ length: new Date(y, m, 1).getDay() }, () => null);
  const all = new Date(y, m + 1, 0).getDate();
  for (let n = 1; n <= all; n++) cells.push({ n, trained: on.has(head + String(n).padStart(2, '0')), today: n === today, ahead: n > today });
  return { name: now.toLocaleDateString('en-US', { month: 'long' }), trained: cells.filter((c) => c?.trained).length, cells };
}

/** The last seven days, today last. */
export function lastWeek(now: Date, days: string[]): { day: string; trained: boolean }[] {
  const on = new Set(days);
  return Array.from({ length: 7 }, (_, i) => {
    const d = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i), 12));
    return { day: d, trained: on.has(d) };
  });
}

export interface Badge { title: string; how: string; got: boolean; icon: 'figure.jumprope' | 'flame.fill' | 'star.fill' | 'flag.checkered' | 'arrow.up.right' | 'ruler.fill'; tone: 'red' | 'green' | 'gold' | 'blue' | 'court' }
/** Earned from real days and real measurements only. */
export function badgesOf(progress: Progress, paths: GoalPath[], history: DayBest[]): Badge[] {
  const stars = paths.flatMap((p) => p.lessons).map((l) => progress.lessons[l.id]?.stars ?? 0);
  const grew = (['broadjump', 'highjump'] as const).some((e) => { const h = history.filter((d) => d.exercise === e); return h.length > 1 && Math.max(...h.slice(1).map((d) => d.cm)) > h[0]!.cm; });
  return [
    { title: 'First jump', how: 'Get one jump measured', got: history.length > 0, icon: 'figure.jumprope', tone: 'blue' },
    { title: 'Full marks', how: 'Three stars on a lesson', got: stars.includes(3), icon: 'star.fill', tone: 'gold' },
    { title: 'On fire', how: 'Train three days in a row', got: progress.bestStreak >= 3, icon: 'flame.fill', tone: 'red' },
    { title: 'New heights', how: 'Beat your first day', got: grew, icon: 'arrow.up.right', tone: 'green' },
    { title: 'Two metres', how: 'Broad jump 200 cm', got: history.some((d) => d.exercise === 'broadjump' && d.cm >= 200), icon: 'ruler.fill', tone: 'court' },
    { title: 'Finish line', how: 'Finish a whole path', got: paths.some((p) => p.lessons.length > 0 && p.lessons.every((l) => l.optional || (progress.lessons[l.id]?.stars ?? 0) > 0)), icon: 'flag.checkered', tone: 'green' },
  ];
}
