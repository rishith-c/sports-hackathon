import type { Exercise, Punch, Rule } from './contract';
import type { Lesson, Unit } from './learn';

interface Draft { id: string; title: string; teaches: string; how: string[]; exercise: Exercise; reps: number; rules: Rule[]; why: string; xp?: number; calls?: Punch[][] }

const lesson = (d: Draft): Lesson => ({
  id: d.id, title: d.title, teaches: d.teaches, how: d.how, needs: 'camera', optional: false, xp: d.xp ?? 20,
  spec: { title: d.title, goal: d.teaches, exercise: d.exercise, sets: 1, repsPerSet: d.reps, restSeconds: 20, rules: d.rules, why: d.why, airpods: 'wrist', ...(d.calls && { calls: d.calls }) },
});

const WEAR = 'Put one AirPod under a wristband on that arm, if you have one.';

/**
 * Ready-made units for sports that hit with the hand. hits.ts counts them, with an AirPod under a wristband or with the camera alone.
 * The limits are starting values chosen by hand, not yet checked on real people.
 */
export const SPORTS: Unit[] = [
  {
    id: 'boxing', title: 'Boxing',
    lessons: [
      lesson({
        id: 'boxing-jab', title: 'Straight jab', teaches: 'Reach all the way out', exercise: 'punch', reps: 8,
        how: ['Face the laptop, sitting or standing, with nothing in reach.', WEAR, 'Hands by your chin. Punch straight ahead until your arm is long.'],
        // Half of the points come from the hand alone, so a game with one AirPod and no camera has a result too.
        rules: [{ metric: 'handSpeed', is: 'atLeast', value: 400, cue: 'Snap it', points: 50 }, { metric: 'elbowAngle', is: 'atLeast', value: 150, cue: 'Reach further', points: 50 }],
        why: 'A straight arm gives the jab its full reach.',
      }),
      lesson({
        id: 'boxing-guard', title: 'Back to guard', teaches: 'Bring the hand home in half a second', exercise: 'punch', reps: 8,
        how: ['Punch, then bring the same hand straight back to your chin.', 'The way back is as fast as the way out.'],
        rules: [
          { metric: 'guardMs', is: 'atMost', value: 500, cue: 'Hand back to your chin', points: 50 },
          { metric: 'handSpeed', is: 'atLeast', value: 400, cue: 'Snap it', points: 50 },
        ],
        why: 'A hand by your chin is ready to protect you and to punch again.',
      }),
      lesson({
        id: 'boxing-fast', title: 'Ten fast ones', teaches: 'Ten punches, less than a second apart', exercise: 'punch', reps: 10, xp: 30,
        how: ['Same hand, ten times.', 'Quick and light. Come back to your chin each time.'],
        rules: [
          { metric: 'gapMs', is: 'atMost', value: 1000, cue: 'Quicker', points: 70 },
          { metric: 'handSpeed', is: 'atLeast', value: 400, cue: 'Snap it', points: 30 },
        ],
        why: 'One punch is easy to see coming. The next one right after it is not.',
      }),
      lesson({
        id: 'boxing-call', title: 'Answer the call', teaches: 'Throw the punch you hear', exercise: 'punch', reps: 12, xp: 30,
        how: ['Left foot in front, or sitting down: your left hand jabs, your right hand crosses.', 'Wait for the call, then answer it as fast as you can.', 'A hook goes round, with a bent arm.'],
        calls: [['jab'], ['jab', 'cross'], ['jab'], ['jab', 'cross', 'hook'], ['jab', 'cross']],
        rules: [
          { metric: 'rightPunch', is: 'atLeast', value: 50, cue: 'Listen for the call', points: 30 },
          { metric: 'callMs', is: 'atMost', value: 1200, cue: 'Answer faster', points: 40 },
          { metric: 'handSpeed', is: 'atLeast', value: 400, cue: 'Snap it', points: 30 },
        ],
        why: 'In the ring you answer what you see and hear, not what you planned.',
      }),
    ],
  },
];
