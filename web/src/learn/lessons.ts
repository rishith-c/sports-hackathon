import type { Exercise, GameSpec, Rule } from '../contract';

/** One step on the path. It teaches one skill and then plays as a normal game. */
export interface Lesson {
  id: string;
  title: string;
  /** The skill, in one short line. */
  teaches: string;
  /** Two or three short lines to read before starting. */
  how: string[];
  /** The sensor that measures this lesson. Without it, nothing can be scored. */
  needs: 'camera' | 'airpods';
  /** An optional lesson never blocks the ones after it. */
  optional: boolean;
  /** Most XP the lesson can give. */
  xp: number;
  spec: GameSpec;
}

export interface Unit {
  id: string;
  title: string;
  lessons: Lesson[];
}

interface Draft {
  id: string;
  title: string;
  teaches: string;
  how: string[];
  exercise: Exercise;
  rules: Rule[];
  why: string;
  sets?: number;
  reps?: number;
  xp?: number;
  airpodsOnly?: boolean;
}

function lesson(d: Draft): Lesson {
  return {
    id: d.id, title: d.title, teaches: d.teaches, how: d.how, xp: d.xp ?? 20,
    needs: d.airpodsOnly ? 'airpods' : 'camera', optional: !!d.airpodsOnly,
    spec: { title: d.title, goal: d.teaches, exercise: d.exercise, sets: d.sets ?? 1, repsPerSet: d.reps ?? 5, restSeconds: 20, rules: d.rules, why: d.why },
  };
}

/**
 * The limits start easy and get tighter along the path.
 * They are starting values chosen by hand, not yet checked on real people. Change them here once docs/results.md has numbers.
 */
export const UNITS: Unit[] = [
  {
    id: 'pushup-basics', title: 'Push-up basics',
    lessons: [
      lesson({
        id: 'pushup-line', title: 'One straight line', teaches: 'Keep your body level',
        how: ['Put the laptop in front of you or beside you.', 'Squeeze your stomach and legs.', 'Shoulders, hips and heels stay in one line.'],
        exercise: 'pushup', rules: [{ metric: 'lineOff', is: 'atMost', value: 18, cue: 'Keep your hips level', points: 100 }],
        why: 'A level body is the base for every other push-up skill.',
      }),
      lesson({
        id: 'pushup-depth', title: 'Go lower', teaches: 'Bend your elbows all the way',
        how: ['Put your hands just wider than your shoulders.', 'Lower until your elbows are near a right angle.', 'Push the floor away.'],
        exercise: 'pushup', rules: [{ metric: 'lowAngle', is: 'atMost', value: 105, cue: 'Go lower', points: 100 }],
        why: 'A deeper push-up trains more of the movement.',
      }),
      lesson({
        id: 'pushup-slow', title: 'Slow it down', teaches: 'Take a full second going down',
        how: ['Say "one thousand" as you go down.', 'Do not drop.', 'Come up at your own speed.'],
        exercise: 'pushup', rules: [{ metric: 'downMs', is: 'atLeast', value: 900, cue: 'Slower on the way down', points: 100 }],
        why: 'Going down slowly keeps you in control of the rep.',
      }),
      lesson({
        id: 'pushup-all', title: 'Put it together', teaches: 'Low, level and slow',
        how: ['Body in one line.', 'Elbows to a right angle.', 'One full second down.'],
        exercise: 'pushup', sets: 2, xp: 30,
        rules: [
          { metric: 'lowAngle', is: 'atMost', value: 95, cue: 'Go lower', points: 50 },
          { metric: 'lineOff', is: 'atMost', value: 15, cue: 'Keep your hips level', points: 30 },
          { metric: 'downMs', is: 'atLeast', value: 900, cue: 'Slower on the way down', points: 20 },
        ],
        why: 'All three push-up skills in the same rep.',
      }),
    ],
  },
  {
    id: 'squat-basics', title: 'Squat basics',
    lessons: [
      lesson({
        id: 'squat-depth', title: 'Sit deeper', teaches: 'Bend your knees further',
        how: ['Stand with your side to the laptop.', 'Sit back, as if onto a chair.', 'Keep your heels on the floor.'],
        exercise: 'squat', rules: [{ metric: 'lowAngle', is: 'atMost', value: 110, cue: 'Sit deeper', points: 100 }],
        why: 'A deeper squat trains more of the movement.',
      }),
      lesson({
        id: 'squat-slow', title: 'Take your time', teaches: 'Take a full second going down',
        how: ['Say "one thousand" as you sit.', 'Do not drop.', 'Stand up strong.'],
        exercise: 'squat', rules: [{ metric: 'downMs', is: 'atLeast', value: 1000, cue: 'Take a full second down', points: 100 }],
        why: 'Going down slowly keeps you in control of the rep.',
      }),
      lesson({
        id: 'squat-all', title: 'Deep and slow', teaches: 'Both squat skills at once',
        how: ['Sit back and deep.', 'One full second down.'],
        exercise: 'squat', sets: 2, reps: 6, xp: 30,
        rules: [
          { metric: 'lowAngle', is: 'atMost', value: 100, cue: 'Sit deeper', points: 60 },
          { metric: 'downMs', is: 'atLeast', value: 1000, cue: 'Take a full second down', points: 40 },
        ],
        why: 'Depth and control in the same rep.',
      }),
    ],
  },
  {
    id: 'control', title: 'Full control',
    lessons: [
      lesson({
        id: 'squat-up', title: 'Smooth on the way up', teaches: 'Stand up without a jerk',
        how: ['Sit deep.', 'Take most of a second to stand up.'],
        exercise: 'squat', reps: 6,
        rules: [
          { metric: 'upMs', is: 'atLeast', value: 800, cue: 'Slower on the way up', points: 60 },
          { metric: 'lowAngle', is: 'atMost', value: 105, cue: 'Sit deeper', points: 40 },
        ],
        why: 'Control in both directions, not only on the way down.',
      }),
      lesson({
        id: 'squat-steady', title: 'Steady head', teaches: 'Keep your head still',
        how: ['Put both AirPods in. This lesson needs them.', 'Look at one spot straight ahead.', 'Move only your legs.'],
        exercise: 'squat', airpodsOnly: true,
        rules: [
          { metric: 'headTilt', is: 'atMost', value: 12, cue: 'Keep your head still', points: 60 },
          { metric: 'shake', is: 'atMost', value: 0.08, cue: 'Smoother, less shaking', points: 40 },
        ],
        why: 'A still head shows that the rest of you is under control.',
      }),
      lesson({
        id: 'pushup-tempo', title: 'Even slower', teaches: 'A second and a half down',
        how: ['Count "one, two" on the way down.', 'Stay level all the way.'],
        exercise: 'pushup',
        rules: [
          { metric: 'downMs', is: 'atLeast', value: 1500, cue: 'Slower on the way down', points: 60 },
          { metric: 'lineOff', is: 'atMost', value: 15, cue: 'Keep your hips level', points: 40 },
        ],
        why: 'More time in the hard part of the push-up.',
      }),
      lesson({
        id: 'pushup-final', title: 'The final ten', teaches: 'Your best ten push-ups',
        how: ['Everything you have learned.', 'Quality first, speed never.'],
        exercise: 'pushup', sets: 2, xp: 40,
        rules: [
          { metric: 'lowAngle', is: 'atMost', value: 90, cue: 'Go lower', points: 45 },
          { metric: 'lineOff', is: 'atMost', value: 12, cue: 'Keep your hips level', points: 30 },
          { metric: 'downMs', is: 'atLeast', value: 1200, cue: 'Slower on the way down', points: 25 },
        ],
        why: 'The tightest limits on the path.',
      }),
    ],
  },
];

/** Every lesson in path order. */
export const LESSONS: Lesson[] = UNITS.flatMap((u) => u.lessons);

export const lessonById = (id: string): Lesson | null => LESSONS.find((l) => l.id === id) ?? null;
