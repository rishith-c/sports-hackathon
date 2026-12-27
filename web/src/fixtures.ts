import type { CoachNote, GameSpec, Rep } from './contract';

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

export const BROAD_GAME: GameSpec = {
  title: 'Long and low',
  goal: 'Improve my broad jump',
  exercise: 'broadjump',
  sets: 2,
  repsPerSet: 3,
  restSeconds: 45,
  rules: [
    { metric: 'armSwing', is: 'atLeast', value: 45, cue: 'Swing your arms further back', points: 30 },
    { metric: 'extendAngle', is: 'atLeast', value: 160, cue: 'Push until your legs are straight', points: 40 },
    { metric: 'landAngle', is: 'atMost', value: 115, cue: 'Land softer, bend your knees', points: 30 },
  ],
  why: 'Arms and a full push add distance before strength does.',
  airpods: 'waist',
};

export const HIGH_GAME: GameSpec = {
  title: 'Straight up',
  goal: 'Jump higher',
  exercise: 'highjump',
  sets: 2,
  repsPerSet: 3,
  restSeconds: 45,
  rules: [
    { metric: 'lowAngle', is: 'atMost', value: 105, cue: 'Dip a little deeper', points: 35 },
    { metric: 'extendAngle', is: 'atLeast', value: 165, cue: 'Push until your legs are straight', points: 35 },
    { metric: 'landAngle', is: 'atMost', value: 125, cue: 'Land softer, bend your knees', points: 30 },
  ],
  why: 'A quick, deep dip stores more push for the way up.',
  airpods: 'waist',
};

const jump = (n: number, over: Partial<Rep> = {}): Rep => ({
  n, start: n * 9000, bottom: n * 9000 + 620, end: n * 9000 + 1900, seenBy: 'both',
  lowAngle: 98, lineOff: null, downMs: 620, upMs: 260, shake: null, headTilt: null,
  heightCm: 38, distanceCm: null, flightMs: 557, extendAngle: 171, armSwing: 58, takeoffAngle: null, landAngle: 112, impact: 3.1, ...over,
});

/** Made-up jumps: a good one, a shallow dip, legs not finished, and a stiff landing. */
export const FAKE_JUMPS: Rep[] = [
  jump(1), jump(2, { lowAngle: 131, heightCm: 31, flightMs: 503 }), jump(3, { extendAngle: 151, heightCm: 34, flightMs: 527 }), jump(4, { landAngle: 152, impact: 5.6 }),
];

/** Made up, for building the screens. Never show it as something Astra said. */
export const SAMPLE_NOTE: CoachNote = {
  good: 'Your dip is quick and your chest stays up.',
  fix: 'Your arms stop swinging before you leave the ground.',
  why: 'Arms that finish high carry you up with them.',
  cue: 'Throw your hands to the sky',
  moments: [{ t: 640, text: 'Arms still at your hips' }, { t: 900, text: 'Legs are straight here' }],
  clear: true,
};
