import type { SkillId } from './skills';

/**
 * What a lesson is called and what it tells the player, written by hand. `names`: the first time, the second time, and after a miss.
 * A name says what you will be able to do, in two to four words.
 */
export interface Words {
  names: [string, string, string];
  /** What one good try looks like, after "2 of 3 jumps with". */
  good: string;
  /** For the easier form: the same thing from another side. */
  easy: string[];
  /** Without jumping, and without anything in the hands. */
  warmUp?: string;
  /** What our own number showed: v is measured, to is what this lesson asks for. After "In your first jump ". */
  seen?: (v: number, to: number) => string;
}
const TOES = 'Rise onto your toes and hold for a breath, five times.', SIT = 'Sit back towards a chair and stop just above it, five times.';

export const WORDS: Record<SkillId, Words> = {
  arms: { names: ['Hands behind you', 'A longer swing', 'Brush your back pockets'], good: 'both hands well behind your hips before you go',
    easy: ['Stand tall and brush your back pockets with both hands.', 'Do that as you dip, then throw your hands at the far wall.', 'A small jump is enough.'],
    warmUp: 'Stand still and swing both arms far back and up again, ten times.', seen: (v, to) => `your arms went back ${v}°, and this lesson asks for ${to}°` },
  legs: { names: ['Finish the push', 'Long from toe to hand', 'Toes leave last'], good: 'straight legs as you leave the floor',
    easy: ['Jump at half power.', 'Feel your heels, then your toes, leave the floor.', 'Only your toes may leave last.'],
    warmUp: TOES, seen: (v, to) => `your knees were at ${v}° as you left the floor, and this lesson asks for ${to}°` },
  landing: { names: ['Land without a sound', 'An even quieter landing', 'Sink into it'], good: 'knees that sink as you land',
    easy: ['Hop forward one small step.', 'Let your knees sink until you hear nothing.', 'Stay there for a second.'],
    warmUp: 'Rise onto your toes, drop into a small squat and stop there, five times.', seen: (v, to) => `your knees only bent to ${v}° as you landed, and this lesson asks for ${to}°` },
  dip: { names: ['Load your legs', 'A deeper load', 'Drop and bounce'], good: 'a knee bend that is deep enough, with no stop',
    easy: ['Push your hips back, as if you close a car door.', 'Bounce out at once.', 'A small jump is enough.'],
    warmUp: SIT, seen: (v, to) => `your knees only bent to ${v}° before you went, and this lesson asks for ${to}°` },
  quickDip: { names: ['A short, fast dip', 'Shorter and faster', 'Barely dip, just go'], good: 'a short dip', easy: ['Bend your knees only a little.', 'Go at once.'] },
  angle: { names: ['Fall, then push', 'Out, not up', 'Tip, then jump'], good: 'a take-off that goes out more than up',
    easy: ['Put something soft on the floor two steps ahead.', 'Tip forward until your toes grip.', 'Only then push, straight at it.'],
    warmUp: 'Lean forward from your ankles until you have to take a step, five times.', seen: (v, to) => `you left the floor at ${v}°, and this lesson asks for ${to}° or flatter` },
  jumpUp: { names: ['Up and out', 'A bit more air', 'Over a low box'], good: 'a jump that gets off the floor first', easy: ['Think of a low box in front of you.', 'Jump over it, not into it.'] },

  squatDeep: { names: ['Sit all the way', 'A lower seat', 'Touch the chair'], good: 'hips low enough',
    easy: ['Put a chair behind you.', 'Touch it with your hips and stand up again.', 'Heels stay down.'], seen: (v, to) => `your knees bent to ${v}°, and this lesson asks for ${to}°` },
  squatSlow: { names: ['Slow on the way down', 'Even slower down', 'Count to two'], good: 'a slow way down', easy: ['Say "one, two" out loud as you sit.', 'Stand up any way you like.'] },
  squatSmooth: { names: ['Smooth on the way up', 'No bounce at all', 'Stop, then stand'], good: 'a smooth way up', easy: ['Stop for a moment at the bottom.', 'Then stand up without a jerk.'] },
  squatFast: { names: ['Stand up fast', 'Nearly a jump', 'Pop off the chair'], good: 'a fast way up', easy: ['Sit only half as low.', 'Pop up tall, feet on the floor.'] },
  squatSteady: { names: ['Squat without wobbling', 'Still as a tree', 'Slow and steady'], good: 'no wobble', easy: ['Feet a little wider.', 'Look at one spot on the wall.'] },
  squatHigh: { names: ['Small and easy', 'Still small, still easy', 'Only a little bend'], good: 'a small bend', easy: ['Bend only as far as feels good.', 'Hold on to a chair if you like.'] },

  pushLine: { names: ['One straight line', 'A stiffer line', 'Hips level, half way'], good: 'hips in line with your body',
    easy: ['Squeeze your stomach before you move.', 'Go down only half way.', 'Your hips move with your chest.'], warmUp: 'Hold the top of a push-up for ten breaths.',
    seen: (v, to) => `your hips left the line by ${v}°, and this lesson allows ${to}°` },
  pushDeep: { names: ['Chest near the floor', 'Closer to the floor', 'A little lower'], good: 'elbows that bend far enough',
    easy: ['Hands a little wider.', 'Go one hand lower than last time.', 'Push the floor away.'], seen: (v, to) => `your elbows bent to ${v}°, and this lesson asks for ${to}°` },
  pushSlow: { names: ['Slow on the way down', 'Even slower down', 'Count to two'], good: 'a slow way down', easy: ['Say "one, two" out loud on the way down.', 'Come up any way you like.'] },
  pushSmooth: { names: ['Smooth on the way up', 'No jerk at all', 'Stop, then push'], good: 'a smooth way up', easy: ['Stop for a moment at the bottom.', 'Then push without a jerk.'] },
  pushFast: { names: ['Push up fast', 'Pop off the floor', 'Half way, but fast'], good: 'a fast way up', easy: ['Go down only half way.', 'Pop up, hands on the floor.'] },
  pushHead: { names: ['A quiet head', 'An even quieter head', 'Eyes on one spot'], good: 'a head that stays still', easy: ['Pick one spot on the floor.', 'Keep your eyes on it the whole time.'] },
  pushHigh: { names: ['Half way is fine', 'Half way, once more', 'Only a little bend'], good: 'a small bend', easy: ['Go down only as far as feels good.', 'Keep your body level.'] },
};
