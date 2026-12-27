import type { GameSpec, Rep } from './contract';

/** Hand-written games. They let everyone build before the AI works, and they run the demo if the wifi or the key fails. */
export const PUSHUP_GAME: GameSpec = {
  title: 'Low and level',
  goal: 'Improve my pushups',
  exercise: 'pushup',
  sets: 2,
  repsPerSet: 5,
  restSeconds: 30,
  rules: [
    { metric: 'lowAngle', is: 'atMost', value: 95, cue: 'Go lower', points: 50 },
    { metric: 'lineOff', is: 'atMost', value: 15, cue: 'Keep your hips level', points: 30 },
    { metric: 'downMs', is: 'atLeast', value: 900, cue: 'Slower on the way down', points: 20 },
  ],
  why: 'Full depth with a straight body, before adding more reps.',
};

export const SQUAT_GAME: GameSpec = {
  title: 'Sit and drive',
  goal: 'Get stronger legs',
  exercise: 'squat',
  sets: 2,
  repsPerSet: 6,
  restSeconds: 30,
  rules: [
    { metric: 'lowAngle', is: 'atMost', value: 100, cue: 'Sit deeper', points: 60 },
    { metric: 'downMs', is: 'atLeast', value: 1000, cue: 'Take a full second down', points: 40 },
  ],
  why: 'Slow, deep reps train the whole range.',
};

const rep = (n: number, over: Partial<Rep> = {}): Rep => ({
  n, start: n * 2500, bottom: n * 2500 + 1100, end: n * 2500 + 1900, seenBy: 'both',
  lowAngle: 88, lineOff: 7, downMs: 1100, upMs: 800, shake: 0.04, headTilt: 6, ...over,
});

/** Made-up push-ups: good, too shallow, sagging, too fast, and one the AirPods saw but the camera missed. */
export const FAKE_REPS: Rep[] = [
  rep(1),
  rep(2, { lowAngle: 121 }),
  rep(3, { lineOff: 24 }),
  rep(4, { downMs: 420 }),
  rep(5, { seenBy: 'airpods', lowAngle: null, lineOff: null }),
];
