import { formDoor } from './form/door';
import type { Unit } from './learn';
import { findMove } from './moves';
import { SPORTS } from './sports';

/** Pickleball and boxing are ready-made: nobody has to write a path for them. A box jump is a jump. */
export const sportOf = (goal: string): Unit | undefined => SPORTS.find((u) => u.id === (/pickle|\bdink/i.test(goal) ? 'pickleball' : /\b(box(?! ?-?jump)|punch|jab)/i.test(goal) ? 'boxing' : ''));

/** Goals that are more than one exercise, although a word in them also names a move: "running", "dunk a basketball", "lose weight and get abs". */
const BIG = /\b(run(s|ning|ner)?|jog(s|ging)?|sprint\w*|faster|dunk\w*|vertical|leap\w*|jump(s|ing)?\b(?! ?-?jack)|serve|tennis|volleyball|weight|fat|fit(ter|ness)?|shape|stamina|endurance|cardio|abs|core)\b/i;

/** Where a goal goes: to the form coach, to a ready-made unit, to one game of the exercise it names, or to Astra, who writes a path. */
export type GoalWay = { to: 'form'; door: string } | { to: 'unit'; unit: Unit } | { to: 'game' } | { to: 'path' };
export function wayOf(goal: string): GoalWay {
  const door = formDoor(goal), unit = sportOf(goal);
  if (door) return { to: 'form', door };
  if (unit) return { to: 'unit', unit };
  // A path is written for the four movements the game teaches, for goals no camera can measure, such as a marathon, and for everything big.
  const found = findMove(goal);
  return { to: found?.as === 'move' && found.id !== 'pushup' && found.id !== 'squat' && !BIG.test(goal) ? 'game' : 'path' };
}
