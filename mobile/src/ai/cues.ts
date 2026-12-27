import type { Rule } from '../../../web/src/contract';

/**
 * Every sentence the coach can say when a rule is broken. Each one is a recorded clip, so the AI picks from this list and
 * never writes its own. Keep ids stable: the clips are named after them. Eight words at most.
 */
export interface Cue {
  id: string;
  /** jump: broad jump and high jump. floor: squats and push-ups. lineOff is only measured in push-ups. */
  for: 'jump' | 'floor';
  metric: Rule['metric'];
  is: Rule['is'];
  text: string;
}

export const CUES = [
  { id: 'dip-1', for: 'jump', metric: 'lowAngle', is: 'atMost', text: 'Dip a little deeper' },
  { id: 'dip-2', for: 'jump', metric: 'lowAngle', is: 'atMost', text: 'Sit into it before you jump' },
  { id: 'dip-less-1', for: 'jump', metric: 'lowAngle', is: 'atLeast', text: 'Shorter dip, then go' },
  { id: 'arms-1', for: 'jump', metric: 'armSwing', is: 'atLeast', text: 'Swing your arms further back' },
  { id: 'arms-2', for: 'jump', metric: 'armSwing', is: 'atLeast', text: 'Big arm swing this time' },
  { id: 'legs-1', for: 'jump', metric: 'extendAngle', is: 'atLeast', text: 'Push until your legs are straight' },
  { id: 'legs-2', for: 'jump', metric: 'extendAngle', is: 'atLeast', text: 'Finish the push, all the way' },
  { id: 'land-1', for: 'jump', metric: 'landAngle', is: 'atMost', text: 'Land softer, bend your knees' },
  { id: 'land-2', for: 'jump', metric: 'landAngle', is: 'atMost', text: 'Sink into the landing' },
  { id: 'angle-up-1', for: 'jump', metric: 'takeoffAngle', is: 'atLeast', text: 'Jump up and out' },
  { id: 'angle-out-1', for: 'jump', metric: 'takeoffAngle', is: 'atMost', text: 'More forward, less up' },

  { id: 'lower-1', for: 'floor', metric: 'lowAngle', is: 'atMost', text: 'Go a little lower' },
  { id: 'lower-2', for: 'floor', metric: 'lowAngle', is: 'atMost', text: 'A bit deeper on the next one' },
  { id: 'higher-1', for: 'floor', metric: 'lowAngle', is: 'atLeast', text: 'Not so deep, stay comfortable' },
  { id: 'higher-2', for: 'floor', metric: 'lowAngle', is: 'atLeast', text: 'Stop a little higher' },
  { id: 'line-1', for: 'floor', metric: 'lineOff', is: 'atMost', text: 'Keep your hips level' },
  { id: 'line-2', for: 'floor', metric: 'lineOff', is: 'atMost', text: 'One straight line, shoulders to heels' },
  { id: 'slow-down-1', for: 'floor', metric: 'downMs', is: 'atLeast', text: 'Slower on the way down' },
  { id: 'slow-down-2', for: 'floor', metric: 'downMs', is: 'atLeast', text: 'Take your time going down' },
  { id: 'fast-up-1', for: 'floor', metric: 'upMs', is: 'atMost', text: 'Push up faster' },
  { id: 'fast-up-2', for: 'floor', metric: 'upMs', is: 'atMost', text: 'Drive up with more power' },
  { id: 'slow-up-1', for: 'floor', metric: 'upMs', is: 'atLeast', text: 'Slower on the way up' },
  { id: 'slow-up-2', for: 'floor', metric: 'upMs', is: 'atLeast', text: 'Smooth and easy coming up' },
  { id: 'steady-1', for: 'floor', metric: 'shake', is: 'atMost', text: 'Nice and steady' },
  { id: 'steady-2', for: 'floor', metric: 'shake', is: 'atMost', text: 'Try not to wobble' },
  { id: 'head-1', for: 'floor', metric: 'headTilt', is: 'atMost', text: 'Keep your head still' },
  { id: 'head-2', for: 'floor', metric: 'headTilt', is: 'atMost', text: 'Eyes on one spot' },
] as const satisfies readonly Cue[];

export type CueId = (typeof CUES)[number]['id'];

/** GameSpec carries the words, the clips are filed by id. This gets from one to the other. */
export const cueIdFor = (text: string): CueId | null => CUES.find((c) => c.text === text)?.id ?? null;
