import type { Exercise, Place, Rule } from '../../../web/src/contract';
import { CUES, type CueId } from './cues';
import type { FactId } from './questions';

/**
 * Everything a lesson can teach. The AI picks skills from this list and puts them in order. The words, the limits and the
 * AirPods advice are written here by hand, so nothing on screen depends on the AI knowing how to jump.
 * The names are the same as in modules/goal-ai/ios/PathPlanner.swift, and check/path.test.ts compares them.
 */
export interface Skill {
  /** Null: whatever jump the path is about. */
  exercise: 'squat' | 'pushup' | null;
  metric: Rule['metric'];
  is: Rule['is'];
  /** The limit for a first try and for an athlete. Chosen by hand, not yet checked on real people. */
  easy: number;
  hard: number;
  cues: [CueId, CueId?];
  /** For the first and the second time it comes up on a path. */
  titles: [string, string];
  teaches: string;
  how: string[];
  why: string;
  airpods: Airpods;
  facts: [FactId, FactId?];
  /** Only the AirPods can measure it, so it may not block the path. */
  needsAirpods?: true;
}
export interface Airpods { place: Place; why: string }

/** One stays in an ear wherever that works, so the player hears the coach. */
const HIPS: Airpods = { place: 'waist', why: 'Keep one in your ear and tuck the other in your waistband. It rides with your hips, so it feels the whole push.' };
const WRIST: Airpods = { place: 'wrist', why: 'Keep one in your ear and tuck the other under a sweatband or a tight sleeve. It feels how hard your arm swings.' };
const SOCK: Airpods = { place: 'ankle', why: 'Keep one in your ear and tuck the other in your sock. It is closest to the floor, so it feels the landing best.' };
const CHEST: Airpods = { place: 'ears', why: 'Keep both in. Your head moves with your chest, so they feel every rep.' };
const HEAD: Airpods = { place: 'ears', why: 'Keep both in. This one is all about your head, and they feel it move.' };

export const SKILLS = {
  dip: {
    exercise: null, metric: 'lowAngle', is: 'atMost', easy: 120, hard: 90, cues: ['dip-1', 'dip-2'],
    titles: ['Load the spring', 'A deeper spring'], teaches: 'Bend your knees before you jump',
    how: ['Stand side on to the phone.', 'Bend your knees, then go straight away.', 'No waiting at the bottom.'],
    why: 'A quick, deep dip gives your legs more room to push.', airpods: HIPS, facts: ['dip-go', 'dip-why'],
  },
  quickDip: {
    exercise: null, metric: 'lowAngle', is: 'atLeast', easy: 85, hard: 100, cues: ['dip-less-1'],
    titles: ['Short and snappy', 'Even snappier'], teaches: 'Dip less, go sooner',
    how: ['Bend your knees only part of the way.', 'Go straight away.'],
    why: 'A shorter dip is quicker to turn around.', airpods: HIPS, facts: ['dip-go'],
  },
  arms: {
    exercise: null, metric: 'armSwing', is: 'atLeast', easy: 35, hard: 72, cues: ['arms-1', 'arms-2'],
    titles: ['Swing big', 'Swing bigger'], teaches: 'Swing your arms from far behind you',
    how: ['Reach both arms far back.', 'Throw them forward and up as you push.', 'You may look silly. It works.'],
    why: 'Arms that swing from far back help carry you off the floor.', airpods: WRIST, facts: ['arms-further', 'arms-when'],
  },
  legs: {
    exercise: null, metric: 'extendAngle', is: 'atLeast', easy: 152, hard: 170, cues: ['legs-1', 'legs-2'],
    titles: ['Push the floor away', 'Straight as a rocket'], teaches: 'Push until your legs are straight',
    how: ['Push hard against the floor.', 'Keep pushing until your legs are straight.', 'Your toes leave last.'],
    why: 'A push that is finished uses everything your legs have.', airpods: HIPS, facts: ['legs-straight', 'legs-decided'],
  },
  landing: {
    exercise: null, metric: 'landAngle', is: 'atMost', easy: 132, hard: 100, cues: ['land-1', 'land-2'],
    titles: ['Land like a cat', 'Land like a lazy cat'], teaches: 'Bend your knees as you land',
    how: ['Jump at half power.', 'Land on both feet and let your knees sink.', 'Hold still for a second.'],
    why: 'Knees that bend give you more time to stop.', airpods: SOCK, facts: ['landing-soft', 'landing-joints'],
  },
  angle: {
    exercise: null, metric: 'takeoffAngle', is: 'atMost', easy: 46, hard: 36, cues: ['angle-out-1'],
    titles: ['Out, not up', 'Flat and far'], teaches: 'Send your jump forward',
    how: ['Pick a spot on the floor ahead of you.', 'Push towards it, not at the ceiling.', 'Land on both feet.'],
    why: 'A flatter take-off turns more of your push into distance.', airpods: HIPS, facts: ['angle-flat'],
  },
  jumpUp: {
    exercise: null, metric: 'takeoffAngle', is: 'atLeast', easy: 25, hard: 32, cues: ['angle-up-1'],
    titles: ['Up and out', 'A bit more air'], teaches: 'Get off the floor before you go forward',
    how: ['Push up as well as forward.', 'Land on both feet.'],
    why: 'A little height gives you time to travel.', airpods: HIPS, facts: ['legs-decided'],
  },

  squatDeep: {
    exercise: 'squat', metric: 'lowAngle', is: 'atMost', easy: 118, hard: 85, cues: ['lower-1', 'lower-2'],
    titles: ['Take a seat', 'A lower chair'], teaches: 'Bend your knees further',
    how: ['Stand side on to the phone.', 'Sit back, as if onto a chair.', 'Keep your heels on the floor.'],
    why: 'A deeper squat trains more of the movement.', airpods: HIPS, facts: ['squat-muscles', 'squat-feet'],
  },
  squatSlow: {
    exercise: 'squat', metric: 'downMs', is: 'atLeast', easy: 800, hard: 2400, cues: ['slow-down-1', 'slow-down-2'],
    titles: ['Slow is strong', 'Even slower'], teaches: 'Take your time going down',
    how: ['Count slowly as you sit.', 'Do not drop.', 'Stand up at your own speed.'],
    why: 'Going down slowly keeps your muscles working all the way.', airpods: HIPS, facts: ['slow-harder', 'squat-feet'],
  },
  squatSmooth: {
    exercise: 'squat', metric: 'upMs', is: 'atLeast', easy: 900, hard: 2200, cues: ['slow-up-1', 'slow-up-2'],
    titles: ['Glide back up', 'Smooth as butter'], teaches: 'Stand up without a bounce',
    how: ['Sit down as far as you like.', 'Take about a second to stand up.', 'No bounce at the bottom.'],
    why: 'Control in both directions, not only on the way down.', airpods: HIPS, facts: ['smooth-up', 'squat-muscles'],
  },
  squatFast: {
    exercise: 'squat', metric: 'upMs', is: 'atMost', easy: 1100, hard: 600, cues: ['fast-up-2', 'fast-up-1'],
    titles: ['Up like a spring', 'Nearly a jump'], teaches: 'Stand up fast',
    how: ['Sit down with control.', 'Stand up as fast as you can.', 'Your feet stay on the floor.'],
    why: 'A fast push is what a jump is made of.', airpods: HIPS, facts: ['fast-jump', 'squat-muscles'],
  },
  squatSteady: {
    exercise: 'squat', metric: 'shake', is: 'atMost', easy: 0.15, hard: 0.07, cues: ['steady-2', 'steady-1'],
    titles: ['Stand like a tree', 'A calmer tree'], teaches: 'Move without wobbling',
    how: ['This one needs your AirPods.', 'Feet flat, as wide as your shoulders.', 'Move only up and down.'],
    why: 'Less wobble means more control.', airpods: HEAD, facts: ['squat-feet', 'head-sensor'], needsAirpods: true,
  },
  squatHigh: {
    exercise: 'squat', metric: 'lowAngle', is: 'atLeast', easy: 105, hard: 95, cues: ['higher-1', 'higher-2'],
    titles: ['Small and easy', 'Still small, still easy'], teaches: 'Bend only a little',
    how: ['Bend only as far as feels good.', 'Stop well before a deep squat.', 'If anything hurts, stop.'],
    why: 'Small, easy reps you can stop at any time.', airpods: HIPS, facts: ['hurts-stop', 'squat-feet'],
  },

  pushLine: {
    exercise: 'pushup', metric: 'lineOff', is: 'atMost', easy: 22, hard: 11, cues: ['line-1', 'line-2'],
    titles: ['Straight as a plank', 'A stiffer plank'], teaches: 'Keep your body level',
    how: ['Set up side on to the phone.', 'Squeeze your stomach and legs.', 'Shoulders, hips and heels in one line.'],
    why: 'A level body is the base for every other push-up skill.', airpods: CHEST, facts: ['line-parts', 'pushup-weight'],
  },
  pushDeep: {
    exercise: 'pushup', metric: 'lowAngle', is: 'atMost', easy: 116, hard: 82, cues: ['lower-1', 'lower-2'],
    titles: ['Say hi to the floor', 'Closer to the floor'], teaches: 'Bend your elbows further',
    how: ['Hands just wider than your shoulders.', 'Lower your whole body together.', 'Push the floor away.'],
    why: 'A deeper push-up trains more of the movement.', airpods: CHEST, facts: ['pushup-weight', 'pushup-muscles'],
  },
  pushSlow: {
    exercise: 'pushup', metric: 'downMs', is: 'atLeast', easy: 800, hard: 2400, cues: ['slow-down-1', 'slow-down-2'],
    titles: ['Take your time', 'Slower than slow'], teaches: 'Go down slowly',
    how: ['Count slowly as you go down.', 'Do not drop.', 'Come up at your own speed.'],
    why: 'Going down slowly keeps your muscles working all the way.', airpods: CHEST, facts: ['slow-harder', 'pushup-muscles'],
  },
  pushSmooth: {
    exercise: 'pushup', metric: 'upMs', is: 'atLeast', easy: 900, hard: 2200, cues: ['slow-up-1', 'slow-up-2'],
    titles: ['Smooth on the way up', 'Smooth as butter'], teaches: 'Come up without a jerk',
    how: ['Go down as far as you like.', 'Take about a second to come up.', 'No bounce at the bottom.'],
    why: 'Control in both directions, not only on the way down.', airpods: CHEST, facts: ['smooth-up', 'pushup-muscles'],
  },
  pushFast: {
    exercise: 'pushup', metric: 'upMs', is: 'atMost', easy: 1100, hard: 600, cues: ['fast-up-1', 'fast-up-2'],
    titles: ['Push like you mean it', 'Pop up'], teaches: 'Come up fast',
    how: ['Go down with control.', 'Push up as fast as you can.', 'Your hands stay on the floor.'],
    why: 'Pushing fast trains power as well as strength.', airpods: CHEST, facts: ['pushup-muscles', 'pushup-weight'],
  },
  pushHead: {
    exercise: 'pushup', metric: 'headTilt', is: 'atMost', easy: 28, hard: 17, cues: ['head-1', 'head-2'],
    titles: ['Quiet head', 'A quieter head'], teaches: 'Keep your head still',
    how: ['This one needs your AirPods.', 'Look at one spot on the floor.', 'Your head goes where your chest goes.'],
    why: 'A still head keeps the rest of you in line.', airpods: HEAD, facts: ['head-sensor', 'line-parts'], needsAirpods: true,
  },
  pushHigh: {
    exercise: 'pushup', metric: 'lowAngle', is: 'atLeast', easy: 105, hard: 95, cues: ['higher-1', 'higher-2'],
    titles: ['Halfway is fine', 'Halfway, once more'], teaches: 'Go down only part of the way',
    how: ['Go down only as far as feels good.', 'Keep your body level.', 'If anything hurts, stop.'],
    why: 'Small, easy reps you can stop at any time.', airpods: CHEST, facts: ['hurts-stop', 'pushup-weight'],
  },
} as const satisfies Record<string, Skill>;

export type SkillId = keyof typeof SKILLS;
export const skillOf = (id: SkillId): Skill => SKILLS[id];

/** What a path for each movement may teach, and what is added when the AI sends too little. Most useful first. */
export const TAUGHT: Record<Exercise, SkillId[]> = {
  broadjump: ['arms', 'legs', 'landing', 'dip', 'angle', 'squatDeep', 'squatSlow', 'squatFast'],
  highjump: ['dip', 'legs', 'arms', 'landing', 'squatDeep', 'squatSlow', 'squatFast'],
  squat: ['squatDeep', 'squatSlow', 'squatSmooth', 'squatFast', 'squatSteady', 'squatHigh'],
  pushup: ['pushLine', 'pushDeep', 'pushSlow', 'pushSmooth', 'pushFast', 'pushHead', 'pushHigh'],
  // Hits have ready-made units, in sports.ts. No planner writes them.
  dink: [], punch: [],
};

/** For someone in pain, ill or very careful: slow and shallow, no jumps, nothing fast. */
export const GENTLE: Partial<Record<Exercise, SkillId[]>> = {
  squat: ['squatHigh', 'squatSlow', 'squatSmooth'],
  pushup: ['pushHigh', 'pushSlow', 'pushSmooth'],
};

export const cueText = (id: CueId) => CUES.find((c) => c.id === id)!.text;
