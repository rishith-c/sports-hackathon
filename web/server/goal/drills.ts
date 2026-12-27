import type { Exercise, Rule } from '../../src/contract';
import { type Move, type MoveId, MOVES, rulesFor } from '../../src/moves';

/**
 * Movements as lessons, for goals that are a sport and not one movement: running, basketball, a high kick. Most come from src/moves,
 * three are described here. A camera counts them, and only the dribble needs anything, a ball. The words are written by hand.
 */
export interface Drill {
  /** The first time, the second time, and after a miss. */
  names: [string, string, string];
  teaches: string;
  /** Why it helps, for a goal that nobody wrote a line for. */
  gives: string;
  /** What is counted, and what one good one looks like: "10 of 20 steps with a knee that comes up". */
  unit: string;
  good: string;
  easy: string[];
  /** In one set, as src/moves counts: one for five seconds of a hold, and one for a left and a right step together. */
  tries: number;
  /** Our own first limit, where the library's does not fit. */
  bar?: number;
  /** Our own description, for what the library does not have, or does not count well enough. */
  move?: Move;
  /** Done fast on purpose, so nobody is asked to slow down. */
  quick?: true;
}

export const DRILLS = {
  running: { names: ['Knees up', 'Knees higher', 'March, then run'], teaches: 'Lift your knees with every step', gives: 'Every step starts with a knee that comes up.',
    unit: 'steps', good: 'a knee that comes up', easy: ['March on the spot first.', 'Lift each knee as high as you can.', 'Run only when that feels easy.'], tries: 10 },
  lunge: { names: ['One leg at a time', 'A deeper step', 'A shorter step'], teaches: 'Carry yourself on one leg', gives: 'Each leg learns to do the work without the other.',
    unit: 'lunges', good: 'knees that bend far enough', easy: ['Hold on to a wall with one hand.', 'Take a shorter step.', 'Go down as far as you can, then stand up.'], tries: 6 },
  jumpingjack: { names: ['Find the beat', 'Bigger and wider', 'Step, do not jump'], teaches: 'Move arms and legs together', gives: 'Arms and legs on one beat get all of you going.',
    unit: 'jumping jacks', good: 'arms all the way up', easy: ['Step one foot out instead of jumping.', 'Arms up every time.'], tries: 10 },
  plank: { names: ['A still middle', 'Stiller and longer', 'Squeeze, then hold'], teaches: 'Hold your body in one line', gives: 'A middle that holds still passes your push on.',
    unit: 'seconds', good: 'your body in one line', easy: ['Squeeze your stomach and legs first.', 'Then lift your hips into line.', 'Keep breathing.'], tries: 3 },
  sideplank: { names: ['Strong from the side', 'A straighter side', 'Top foot in front'], teaches: 'Hold your hips up from the side', gives: 'Your side keeps you upright when you stand on one leg.',
    unit: 'seconds', good: 'your hips off the floor', easy: ['Put your top foot in front of the other one.', 'Lift your hips and keep breathing.'], tries: 3 },
  legraise: { names: ['Legs up, back flat', 'Legs higher', 'Hands under your hips'], teaches: 'Lift your legs and keep your back still', gives: 'The muscles that lift your legs work here on their own.',
    unit: 'leg raises', good: 'legs that come all the way up', easy: ['Put your hands under your hips.', 'Bend your knees a little.', 'Lower your legs slowly.'], tries: 6 },
  hinge: { names: ['Fold at your hips', 'Hips further back', 'Hands on your thighs'], teaches: 'Push your hips back and stand up tall', gives: 'Here the back of your legs does the work.',
    unit: 'bends', good: 'hips that go far back', easy: ['Slide your hands down your thighs.', 'Knees soft, back flat.', 'Stand up tall.'], tries: 6 },
  glutebridge: { names: ['Lift your hips', 'Hips higher', 'Feet closer in'], teaches: 'Push with your hips', gives: 'Your hips push you forward, and here they work on their own.',
    unit: 'bridges', good: 'hips all the way up', easy: ['Bring your feet closer to you.', 'Push through your heels.'], tries: 6 },
  climber: { names: ['Knees to your chest', 'Knees further in', 'One slow knee at a time'], teaches: 'Drive your knees while your body stays still', gives: 'Your knees drive while your middle holds still.',
    unit: 'knee drives', good: 'a knee that comes far in', easy: ['One knee at a time, slowly.', 'Keep your hips low.'], tries: 8 },
  wallsit: { names: ['Low and still', 'Lower and still', 'A higher seat'], teaches: 'Stay low without moving', gives: 'Your legs learn to hold you while you are low.',
    unit: 'seconds', good: 'your knees bent far enough', easy: ['Slide up a little.', 'Keep your back on the wall.', 'Keep breathing.'], tries: 3 },
  throw: { names: ['Up and over', 'A higher reach', 'Slow arm first'], teaches: 'Bring your arm up and over', gives: 'Your arm goes high before it goes fast.',
    unit: 'throws', good: 'your elbow at shoulder height or above', easy: ['No ball, and only half speed.', 'Reach for the ceiling, then let your arm drop.'], tries: 6,
    // The library asks for 121 degrees between body and upper arm. In our own example of a good throw the camera reads 94 to 116.
    bar: 88 },
  shot: { names: ['Your shot', 'The same shot again', 'Your shot, no ball'], teaches: 'Finish your shot with a straight arm', gives: 'The same finish every time makes a shot you can repeat.',
    unit: 'shots', good: 'your hands high at the end', easy: ['Leave the ball for now.', 'Push up and out, and freeze there.'], tries: 6, quick: true,
    // The library follows one elbow. In our examples of good shots it counts two or three for each shot, because the guide hand bends too. Both arms go up once.
    move: { name: 'Basketball shot', kind: 'reps', joint: 'shoulder', rest: 30, turn: 125, first: 'up', position: 'standing', straight: false, sides: 'both', view: 'side', cue: 'Finish higher',
      how: ['Stand side on to the camera, with or without a ball.', 'Push up and out until your shooting arm is straight.', 'Keep your hands up there for a moment.'] } },
  dribble: { names: ['Pound it low', 'Harder and lower', 'Slow and low'], teaches: 'Push the ball down and keep your eyes up', gives: 'A ball you control without looking leaves your eyes for the game.',
    unit: 'dribbles', good: 'a firm push down', easy: ['No ball? Push the air down to your knee.', 'Slow and low first.', 'Bend your knees a little.'], tries: 12, bar: 125, quick: true,
    move: { name: 'Dribble', kind: 'reps', joint: 'elbow', rest: 100, turn: 150, first: 'down', position: 'standing', straight: false, sides: 'either', view: 'side', cue: 'Push the ball down',
      how: ['Take a ball in the hand that is closer to the camera.', 'Push it down hard, no higher than your hip.', 'Eyes up, not on the ball.'] } },
  balance: { names: ['Still on one leg', 'Stiller on one leg', 'A hand on the wall'], teaches: 'Stand on one leg without moving', gives: 'One leg learns to carry you while the other one is free.',
    unit: 'seconds', good: 'your knee up', easy: ['Put one hand on a wall.', 'Lift your knee only as high as you can hold it.', 'Look at one spot.'], tries: 3, bar: 110,
    move: { name: 'Balance on one leg', kind: 'hold', joint: 'hip', rest: 95, turn: 95, first: 'up', position: 'standing', straight: false, sides: 'either', view: 'side', cue: 'Lift your knee',
      how: ['Stand side on to the camera.', 'Lift the knee that is closer to the camera to hip height.', 'Stand tall and stay there.'] } },
} satisfies Partial<Record<MoveId, Drill>> & Record<string, Drill>;
export type DrillId = keyof typeof DRILLS;

export const isDrill = (id: string): id is DrillId => Object.hasOwn(DRILLS, id);
export const drillOf = (id: DrillId): Drill => DRILLS[id];
export const moveOf = (id: DrillId): Move => drillOf(id).move ?? MOVES[id as MoveId];

/** The rules of the library, harder by a small notch or, below zero, easier by bigger ones. The points stay as they are. */
export function barFor(id: DrillId, up = 0): Rule[] {
  const m = moveOf(id), all = rulesFor(m);
  return (drillOf(id).quick ? [{ ...all[0]!, points: 100 }] : all).map((r, i) => {
    const from = i ? r.value : drillOf(id).bar ?? r.value;
    if (i || !up) return { ...r, value: from };
    const notch = (r.metric === 'lineOff' ? 4 : Math.max(5, Math.round(Math.abs(m.rest - m.turn) / 10))) * (up > 0 ? 0.4 : 1), v = from + (r.is === 'atMost' ? -up : up) * notch;
    return { ...r, value: Math.min(180, Math.max(5, Math.round(v))) };
  });
}
/** One star needs half of the points. */
export function passDrill(id: DrillId, tries: number): string {
  const d = drillOf(id), one = { reps: 1, hold: 5, cycle: 2 }[moveOf(id).kind];
  return `${Math.ceil(tries / 2) * one} of ${tries * one} ${d.unit} with ${d.good}`;
}
/** The family the engine needs. It is never shown, and nothing is counted by it. */
export const familyOf = (id: DrillId): Exercise => (moveOf(id).position === 'faceDown' || moveOf(id).joint === 'elbow' ? 'pushup' : 'squat');
