import type { Moves } from '../person';

/**
 * A routine is a row of moves on a beat. The coach does them and the player copies, like looking into a mirror.
 * The motions were recorded from real people. Their key moments, like the top of a jump, are put on the beat,
 * and the time between is stretched a little. Jumps keep their real speed, because gravity does not follow music.
 */

/** 115 beats a minute. At this speed one beat is the real time from the dip of a jump to its top, and from the top to the landing. */
export const BPM = 115;
export const BEAT = 60 / BPM;

/** What the player hears and reads when one part of the body was behind. */
export type Part = 'arms' | 'legs' | 'knees' | 'lean' | 'height';

export interface Step {
  id: string;
  name: string;
  /** Three words at most, for the card. */
  cue: string;
  /** The recorded motion. */
  move: string;
  beats: number;
  /** Which moment of the recording is on which beat, in seconds. Time can run backwards for a slow bend. */
  keys: [beat: number, seconds: number][];
  /** The moment for the picture on the card, as a beat. */
  picture: number;
  /** What to say when the legs did too little. */
  more: string;
  /** What this move is good for. */
  why: string;
}

const steps = {
  squat: { name: 'Squat', cue: 'Sit down low', move: 'squat', beats: 4, picture: 2, keys: [[0, 0], [2, 1.4], [4, 2.7]], more: 'Go lower', why: 'Strong legs to push off' },
  jacks: { name: 'Jumping jacks', cue: 'Arms and feet out', move: 'jacks', beats: 4, picture: 1, keys: [[0, 0.25], [1, 0.88], [2, 1.42], [3, 1.92], [4, 2.46]], more: 'Feet wider', why: 'Quick feet' },
  knees: { name: 'Knee lifts', cue: 'Knees up high', move: 'kneelift', beats: 4, picture: 1, keys: [[0, 0], [1, 0.58], [2, 1.2], [3, 1.88], [4, 2.55]], more: 'Knees higher', why: 'The knee drive of a jump' },
  bends: { name: 'Side bends', cue: 'Reach over', move: 'sidebend', beats: 8, picture: 2, keys: [[0, 0.1], [2, 1.2], [3, 2.55], [4, 3.18], [6, 4], [7, 4.3], [8, 3.24]], more: 'Lean further', why: 'Loosens the sides' },
  punch: { name: 'One two', cue: 'Left, then right', move: 'boxing', beats: 4, picture: 2.1, keys: [[0, 2.1], [1, 2.42], [2, 2.66], [3, 2.95], [4, 3.1]], more: 'Step into it', why: 'Turns the hips fast' },
  tuck: { name: 'Quick jump', cue: 'Dip, then up', move: 'tuckjump', beats: 4, picture: 1, keys: [[0, 0.02], [1, 0.54], [2, 1.06], [3, 1.55], [4, 2.0]], more: 'Go lower first', why: 'Jumping off the floor fast' },
  jump: { name: 'Your highest jump', cue: 'Everything you have', move: 'highjump', beats: 4, picture: 1.2, keys: [[0, 0.1], [1, 0.62], [2, 1.15], [3, 1.7], [4, 2.25]], more: 'Go lower first', why: 'This one is measured' },
} satisfies Record<string, Omit<Step, 'id'>>;
export type StepId = keyof typeof steps;
export const STEPS = Object.fromEntries(Object.entries(steps).map(([id, s]) => [id, { id, ...s }])) as Record<StepId, Step>;

/** One move of the routine with its place in the song. */
export interface Turn { step: Step; at: number; index: number }

export interface Routine { name: string; turns: Turn[]; /** In beats, with the count-in and the end. */ length: number }

/** Beats before the first move, to get into place. */
export const LEAD = 8;

export function routine(name: string, ids: StepId[]): Routine {
  let at = LEAD;
  const turns = ids.map((id, index) => { const turn = { step: STEPS[id], at, index }; at += turn.step.beats; return turn; });
  return { name, turns, length: at + 2 };
}

/** About a minute. It wakes the legs up and ends in one jump that is measured. */
export const JUMP_DAY = routine('Jump day', [
  'jacks', 'jacks', 'squat', 'squat', 'knees', 'knees', 'jacks', 'tuck',
  'bends', 'punch', 'punch', 'squat', 'tuck', 'knees', 'knees', 'jacks', 'jacks', 'squat', 'tuck', 'tuck', 'jump',
]);
export const SHORT = routine('Quick go', ['jacks', 'jacks', 'squat', 'knees', 'punch', 'tuck', 'jump']);

/** The turn that is on at this beat. */
export const turnAt = (r: Routine, beat: number) => r.turns.find((t) => beat >= t.at && beat < t.at + t.step.beats) ?? null;

/** Where a step is in its recording at this beat. Smooth between the keys, and never past one, so a hit is exactly on its beat. */
export function clock(step: Step, beat: number): number {
  const k = step.keys, n = k.length;
  if (beat <= k[0][0]) return k[0][1];
  if (beat >= k[n - 1][0]) return k[n - 1][1];
  const slope = (i: number) => (k[i + 1][1] - k[i][1]) / (k[i + 1][0] - k[i][0]);
  // Speeds at the keys, after Fritsch and Carlson: no speed where the direction turns, and never more than three times a neighbour.
  const speed = (i: number) => {
    if (i === 0) return slope(0);
    if (i === n - 1) return slope(n - 2);
    const a = slope(i - 1), b = slope(i);
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a + b) / 2, 3 * Math.min(Math.abs(a), Math.abs(b)));
  };
  let i = 0;
  while (beat > k[i + 1][0]) i++;
  const w = k[i + 1][0] - k[i][0], u = (beat - k[i][0]) / w, a = speed(i), b = speed(i + 1);
  return (2 * u ** 3 - 3 * u ** 2 + 1) * k[i][1] + (u ** 3 - 2 * u ** 2 + u) * w * a + (-2 * u ** 3 + 3 * u ** 2) * k[i + 1][1] + (u ** 3 - u ** 2) * w * b;
}

/** What the coach shows at a beat. Between two moves, `mix` goes from 0 to 1 while one pose turns into the next. */
export interface Pose { move: string; seconds: number; /** The motion before this one, while it fades out. */ from: { move: string; seconds: number } | null; mix: number }

/** Beats for going from one move to the next. */
const FADE = 0.45;

export function coachAt(r: Routine, beat: number): Pose {
  const now = turnAt(r, beat);
  const rest = { move: 'highjump', seconds: 0 };
  const last = r.turns[r.turns.length - 1], over = last.at + last.step.beats;
  if (!now) return beat >= over ? { move: last.step.move, seconds: clock(last.step, last.step.beats), from: null, mix: 1 } : { ...rest, from: null, mix: 1 };
  const since = beat - now.at, before = r.turns[now.index - 1];
  const from = before ? { move: before.step.move, seconds: clock(before.step, before.step.beats) } : rest;
  const u = Math.min(1, since / FADE);
  return { move: now.step.move, seconds: clock(now.step, since), from: u < 1 ? from : null, mix: u * u * (3 - 2 * u) };
}

/** Every step must be inside its recording. */
export const fits = (moves: Moves, step: Step) => step.keys.every(([, s]) => s >= 0 && s <= moves.length(moves.find(step.move)));
