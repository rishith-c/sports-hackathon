import type { Exercise, Rule } from '../../src/contract';
import type { SkillId } from '../goal/skills';
import { type Evidence, EVIDENCE_IDS, type EvidenceId, evidenceOf } from './evidence';

/** Finds what the studies say. No server and no page in here, so both can use it. */

export type Found = Evidence & { id: EvidenceId };
const SURE = { strong: 0, some: 1, weak: 2 };
const all: Found[] = EVIDENCE_IDS.map((id) => ({ id, ...evidenceOf(id) }));

/** What helps this movement, and first of all what helps against this fault. The surest first. Empty when no study speaks for that fault. */
export function evidenceFor(movement: Exercise, fault?: Rule['metric'], most = 3): Found[] {
  return all.filter((e) => e.movement.includes(movement) && (fault ? e.faults.includes(fault) : true))
    .sort((a, b) => SURE[a.sure] - SURE[b.sure] || b.year - a.year).slice(0, most);
}

/** For one quiet line on the screen: "Why: {why}, study from {year}". The whole line opens `link`. */
export interface Study { id: string; why: string; year: number; link: string }
const study = ({ id, why, year, link }: Found): Study => ({ id, why, year, link });

/** The study behind one lesson: one the planner named when it fits, or else the surest we have. Null when there is none. */
export function studyFor(movement: Exercise, skill: SkillId, named: readonly string[] = []): Study | null {
  const fit = all.filter((e) => e.about !== 'no-difference' && e.movement.includes(movement) && e.skills.includes(skill))
    .sort((a, b) => +named.includes(b.id) - +named.includes(a.id) || +!!a.about - +!!b.about || SURE[a.sure] - SURE[b.sure]);
  return fit[0] ? study(fit[0]) : null;
}

/** The study behind the fix on the result screen. Null when there is none. */
export function studyOfFault(movement: Exercise, fault: Rule['metric']): Study | null {
  const e = evidenceFor(movement, fault, 99).find((x) => x.about !== 'no-difference');
  return e ? study(e) : null;
}

const MOVEMENT: [RegExp, Exercise][] = [
  [/broad|long jump|(jump|leap).*(further|farther|\bfar\b|distance)/i, 'broadjump'], [/jump|dunk|vertical|leap/i, 'highjump'], [/push.?up|press.?up/i, 'pushup'],
  [/squat|\blegs?\b/i, 'squat'], [/dink|pickle|paddle/i, 'dink'], [/\bjabs?\b|punch|box/i, 'punch'],
];
const PRACTICE = /how (many|much|often|long|fast|quick|soon)|\b(sets?|reps?|rest|days?|weeks?|months?|often|train(ing)?|practi[cs]e|routine|plan)\b/i;
const FEEDBACK = /\b(feedback|tips?|cues?|focus|think(ing)?( about)?|concentrate|score|numbers?)\b/i;
const FAULTS: [RegExp, Rule['metric'][]][] = [
  [/\barms?\b|swing/i, ['armSwing']], [/\bland/i, ['landAngle']], [/dip|deep|depth|\blow(er)?\b|bend/i, ['lowAngle']], [/angle|forward|too high|out or up/i, ['takeoffAngle']],
  [/slow|fast|speed|tempo/i, ['downMs', 'handSpeed', 'speedOff']], [/hips?|\bline\b|sag|plank/i, ['lineOff']],
];

/** What fits a question of the player, two at most. `doing` is what they do now. Empty when it is about something else. */
export function evidenceIn(question: string, doing?: string): Found[] {
  const movement = MOVEMENT.find(([re]) => re.test(question))?.[1] ?? all.flatMap((e) => e.movement).find((m) => m === doing);
  if (!movement) return [];
  const mine = evidenceFor(movement, undefined, 99), faults = FAULTS.filter(([re]) => re.test(question)).flatMap(([, f]) => f);
  const about = faults.length ? mine.filter((e) => e.faults.some((f) => faults.includes(f))) : [];
  const how = PRACTICE.test(question) ? mine.filter((e) => e.about === 'practice') : FEEDBACK.test(question) ? mine.filter((e) => e.about === 'feedback') : [];
  const other = /\b(better|further|farther|higher|improve|stronger|harder|help|how|tip)\b/i.test(question) ? mine.filter((e) => !e.about) : [];
  return [...new Set([...about, ...how, ...(about.length || how.length ? [] : other)])].slice(0, 2);
}
