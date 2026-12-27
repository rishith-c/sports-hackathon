import { formDoor } from './form/door';
import type { Unit } from './learn';
import { findMove } from './moves';
import { SPORTS } from './sports';

/** Pickleball and boxing are ready-made: nobody has to write a path for them. A box jump is a jump. */
export const sportOf = (goal: string): Unit | undefined => SPORTS.find((u) => u.id === (/pickle|\bdink/i.test(goal) ? 'pickleball' : /\b(box(?! ?-?jump)|punch|jab)/i.test(goal) ? 'boxing' : ''));

/** Goals that are more than one exercise, although a word in them also names one: "lose weight and get abs". */
const BIG = /\b(weight|fat|fit(ter|ness)?|shape|stamina|endurance|cardio|abs|core|jump(s|ing)?\b(?! ?-?jack))\b/i;
/** Exercises that a path is written for: our own two, and those that stand for a sport. Every other one is one game. */
const TAUGHT = ['pushup', 'squat', 'running', 'shot', 'throw'];

/** Where a goal goes: to the form coach, to a ready-made unit, to one game of the exercise it names, or to Astra, who writes a path. */
export type GoalWay = { to: 'form'; door: string } | { to: 'unit'; unit: Unit } | { to: 'game' } | { to: 'path' };
export function wayOf(goal: string): GoalWay {
  const door = formDoor(goal), unit = sportOf(goal), found = findMove(goal);
  if (door) return { to: 'form', door };
  if (unit) return { to: 'unit', unit };
  // Jumps, and goals no camera can measure, such as a marathon, get a path too.
  return { to: found?.as === 'move' && !TAUGHT.includes(found.id) && !BIG.test(goal) ? 'game' : 'path' };
}
