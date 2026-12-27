import { WRITTEN } from '../server/goal/mix';
import { strikesIn } from '../server/goal/strikes';
import { TOPICS } from './form/build/topics';
import { formDoor, pathDoor } from './form/door';
import type { Unit } from './learn';
import { findMove } from './moves';
import { SPORTS } from './sports';

/** Only the sport names that the Sports page sends open a ready-made unit. A goal in his own words goes to Astra, also when it is about boxing. */
export const sportOf = (goal: string): Unit | undefined => SPORTS.find((u) => u.id === goal.trim().toLowerCase());

/** Goals that are more than one exercise, although a word in them also names one: "lose weight and get abs". */
const BIG = /\b(weight|fat|fit(ter|ness)?|shape|stamina|endurance|cardio|abs|core|jump(s|ing)?\b(?! ?-?jack))\b/i;
/** Exercises that a path is written for: our own two, and those that stand for a sport. Every other one is one game. */
const TAUGHT = ['pushup', 'squat', 'running', 'shot', 'throw'];

/** A whole sport, or good handles, is a plan. The form coach gets what is about one shot, one throw, one move with the ball or one player to learn from. */
const WHOLE = /basket ?-?ball|\bhoops?\b|handles?\b|dribbl|ball ?-?handling/i, ONE = /\bshoo?t|free ?-?throw|three ?-?pointers?|\bthrees\b|\b3s\b|\blay ?-?ups?\b|cross ?-?over|between|behind|\bform\b/i;

/** The camera can teach a particular skill, even when the whole sport has a plan on home. */
const SPECIFIC = /\b(form|technique|drills?|tutorial|mechanics|qb|quarterback|catch\w*|keeper|goalkeeper|penalt\w*|forehand|backhand|swing|lay[ -]?ups?|passing|pitching|rebound\w*)\b/i;

/** Where a goal goes: to the form coach, to a ready-made unit, to one game of the exercise it names, or to Astra, who writes a path. */
export type GoalWay = { to: 'form'; door: string } | { to: 'unit'; unit: Unit } | { to: 'game' } | { to: 'path' };
export function wayOf(goal: string): GoalWay {
  const door = formDoor(goal), unit = sportOf(goal), found = findMove(goal);
  if (unit) return { to: 'unit', unit };
  if (strikesIn(goal)) return { to: 'path' };
  const game = found?.as === 'move' && !TAUGHT.includes(found.id) && !BIG.test(goal);
  // The studio can generate a fallback URL for *any* text. Only send a custom course
  // there when it has a topic and the home coach has no better match.
  if (door && door === pathDoor(goal)) {
    const topic = TOPICS.some((t) => t.words.test(goal));
    if (topic && (SPECIFIC.test(goal) || (!game && !WRITTEN.some((w) => w.goal.test(goal))))) return { to: 'form', door };
  } else if (door) {
    const wholeSport = WHOLE.test(goal) && !ONE.test(goal) && !door.includes('player') && !door.includes('&check');
    return wholeSport ? { to: 'path' } : { to: 'form', door };
  }
  // Jumps, and goals no camera can measure, such as a marathon, get a path too.
  return { to: game ? 'game' : 'path' };
}
