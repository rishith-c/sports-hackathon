import { besides, buildPath, careFor, type GoalPath, leadFor, type RawPath } from './path';
import type { Saw } from './saw';

/** Paths for when Apple's AI is not there. They hold the same few choices the AI makes, and go through the same builder. */
export const SAVED = {
  broad: { exercise: 'broadjump', skills: ['arms', 'legs', 'landing', 'angle'], testReps: 3, title: 'Jump further' },
  high: { exercise: 'highjump', skills: ['dip', 'legs', 'arms', 'landing'], testReps: 3, title: 'Jump higher' },
  landing: { exercise: 'highjump', skills: ['landing', 'dip', 'squatSlow'], testReps: 3, title: 'Softer landings' },
  pushup: { exercise: 'pushup', skills: ['pushLine', 'pushDeep', 'pushSlow'], testReps: 5, title: 'Better push-ups' },
  squat: { exercise: 'squat', skills: ['squatDeep', 'squatSlow', 'squatSmooth'], testReps: 6, title: 'Stronger legs' },
  gentleSquat: { exercise: 'squat', skills: ['squatHigh', 'squatSlow', 'squatSmooth'], testReps: 4 },
  gentlePushup: { exercise: 'pushup', skills: ['pushHigh', 'pushSlow', 'pushSmooth'], testReps: 4 },
} satisfies Record<string, RawPath>;

const WORDS: [RegExp, keyof typeof SAVED][] = [
  [/\bland/i, 'landing'],
  [/broad|long jump|triple jump|(jump|leap|\bhop).*(further|farther|distance|\bfar\b)|sprint|blocks/i, 'broad'],
  [/jump|dunk|vertical|leap|\bhop|basketball|volleyball|header|goal ?keep|goalie|explosive/i, 'high'],
  [/push.?up|press.?up|\bplank|chest|\bpecs?\b|\barms?\b|triceps|shoulder|\bcore\b|\babs\b|swim|box|punch|throw|climb|bench|upper body/i, 'pushup'],
  [/squat|\blegs?\b|thigh|quads|glute|butt|\bbum\b|\brun|marathon|\bski|cycl|bike|hik|walk|stairs|danc|ballet|fenc|horse|\brid(e|ing)\b|skat|surf|golf|soccer|football|hockey|karate|martial|yoga|weight|\bfit(ter|ness)?\b|in shape|balance/i, 'squat'],
];

function inWords(goal: string) {
  const lead = leadFor(goal);
  return lead ? besides(lead) : WORDS.find(([re]) => re.test(goal))?.[1];
}

export function savedKey(goal: string): keyof typeof SAVED {
  const care = careFor(goal);
  if (care.exercise) return care.exercise === 'squat' ? 'gentleSquat' : 'gentlePushup';
  return inWords(goal) ?? 'high';
}

/** Tells the AI which movement the goal's words point to. On its own it turned "dunk by summer" into squats. */
export function movementHint(goal: string): string {
  const key = inWords(goal);
  if (!key) return '';
  const e = SAVED[key].exercise;
  return `This goal needs ${e === 'highjump' ? 'jumpHigh' : e === 'broadjump' ? 'jumpFar' : e}.${key === 'landing' ? ' Start with landing.' : ''}`;
}

export type Why = 'off' | 'unsupported' | 'downloading' | 'missing' | 'empty' | 'slow' | 'declined' | 'failed';
/** Said on screen when the AI did not write the path. */
export const NOTES: Record<Why, string> = {
  off: 'Apple Intelligence is off on this Mac, so this is a saved path. You can turn it on in System Settings.',
  unsupported: 'This Mac does not have Apple’s on-device AI, so this is a saved path.',
  downloading: 'Apple’s on-device AI is still downloading, so this is a saved path. Try again later.',
  missing: 'The on-device AI is not running, so this is a saved path.',
  empty: 'You did not write a goal, so this is a saved path to start with.',
  slow: 'The AI took too long, so this is a saved path.',
  declined: 'Apple’s AI would not work with those words, so this is a saved path.',
  failed: 'The AI could not finish this one, so this is a saved path.',
};

/** A path with no AI, at once. */
export function savedPath(goal: string, note = 'This is a saved path. The AI did not write it.', id = newId(), saw: Saw | null = null, named = true): GoalPath {
  const words = tidyGoal(goal);
  const raw: RawPath = { ...SAVED[savedKey(words)] };
  const asked = /(\d+)\s*(?:\w+\s+)?(?:push|press|squat|jump|rep)/i.exec(words);
  if (asked) raw.testReps = Number(asked[1]);
  return buildPath(raw, words || raw.title!, id, true, 'saved', note, saw, named)!.path;
}

/** Path ids are part of the lesson ids that progress is saved under, so they may never repeat. */
let made = 0;
export const newId = () => `path-${Date.now().toString(36)}${(made++).toString(36)}`;

export const tidyGoal = (goal: string) => goal.replace(/["“”\s]+/g, ' ').trim().slice(0, 160);
