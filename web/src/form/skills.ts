import { findMove, MOVES, rulesFor, type Move, type MoveId } from '../moves';
import { findJumps, findReps, findShots, findThrows } from './find';
import { HANDLES } from './handles';
import type { Skill, Stat, Tip } from './types';

/**
 * Everything the app can record and grade, and what good form means for it.
 * `pros` is what this same code measures on the two shots Mario rebuilt from film (web/src/game/SHOTS.md). A test keeps them equal.
 * Shot numbers follow a study of ten professional three-point shooters (PMC9590067: knee 112 ± 7, arm 57 ± 8 degrees above level),
 * made wider because this is for kids. All other limits are chosen by hand from common coaching advice.
 */
const tip = (cue: string, title: string, ...how: string[]): Tip => ({ cue, title, how });

const SHOT: Stat[] = [
  { id: 'kneeBend', label: 'Knee bend', unit: '°', good: [90, 132], points: 15, pros: { klay: 110, ray: 108 },
    high: tip('Bend your knees more', 'Load your legs', 'Bend your knees before the ball goes up.', 'Feel them like a spring.', 'Push the floor away as you shoot.'),
    low: tip('Do not sink so deep', 'A smaller dip', 'Bend only as much as a small jump needs.', 'Go straight up from there.') },
  { id: 'setElbow', label: 'Elbow before the push', unit: '°', good: [60, 118], points: 20, pros: { klay: 90, ray: 110 },
    high: tip('Bend your elbow into an L', 'Make an L', 'Bring the ball up in front of your forehead.', 'Your arm looks like the letter L.', 'Keep your elbow under the ball.'),
    low: tip('Keep the ball in front of you', 'Ball in front', 'Hold the ball a little in front of your forehead.', 'Do not let it go behind your head.') },
  { id: 'releaseElbow', label: 'Arm as you let go', unit: '°', good: [150, 180], points: 25, pros: { klay: 175, ray: 176 },
    low: tip('Straighten your arm all the way', 'Finish straight', 'Push up until your arm is straight.', 'Let the ball roll off your fingers.', 'Wave goodbye to the ball.') },
  { id: 'armUp', label: 'Shooting up', unit: '°', good: [48, 80], points: 20, pros: { klay: 60, ray: 62 },
    low: tip('Shoot up, not out', 'Over the wall', 'Aim above the rim, not at it.', 'Finish with your hand as high as you can.'),
    high: tip('Send it forward a little', 'Up and out', 'Reach towards the rim as you let go.') },
  { id: 'follow', label: 'Hold the finish', unit: 's', good: [0.5, 9], points: 20, pros: { klay: 1.3, ray: 1.28 },
    low: tip('Hold your finish', 'Freeze your hand', 'Leave your arm up until the ball lands.', 'Count one, two.') },
  { id: 'release', label: 'Dip to release', unit: 's', good: [0.2, 1.1], points: 0, pros: { klay: 0.36, ray: 0.49 },
    high: tip('One smooth move, no stop', 'No stop at the top', 'Legs and arms go up together.', 'Do not wait with the ball above your head.') },
  { id: 'lean', label: 'Body lean', unit: '°', good: [0, 14], points: 0, pros: { klay: 6, ray: 5 },
    high: tip('Stay tall when you let go', 'Stand tall', 'Keep your shoulders over your hips.', 'Land close to where you jumped.') },
  { id: 'jump', label: 'Jump', unit: 'cm', good: [0, 120], points: 0, pros: { klay: 34, ray: 42 } },
];

const THROW: Stat[] = [
  { id: 'elbowHigh', label: 'Elbow height', unit: '°', good: [70, 120], points: 30,
    low: tip('Lift your elbow to your shoulder', 'Elbow up', 'Bring your elbow as high as your shoulder.', 'Your hand is above your elbow.'),
    high: tip('Lower your elbow a little', 'Elbow level', 'Keep your elbow level with your shoulder.') },
  { id: 'cockElbow', label: 'Elbow before the throw', unit: '°', good: [60, 125], points: 20,
    high: tip('Bend your arm more', 'Make an L', 'Bend your elbow like the letter L.', 'Then let your arm fly.'),
    low: tip('Open your arm a little', 'Open the L', 'Keep the ball away from your head.') },
  { id: 'stride', label: 'Step', unit: '×', good: [0.45, 1.2], points: 25,
    low: tip('Take a bigger step', 'Step at the target', 'Step with the foot across from your throwing arm.', 'Point your toes at the target.') },
  { id: 'reach', label: 'Arm as you let go', unit: '°', good: [135, 180], points: 25,
    low: tip('Reach out as you let go', 'Long arm', 'Let your arm get long in front of you.', 'Finish across your body.') },
  { id: 'handSpeed', label: 'Hand speed', unit: 'm/s', good: [0, 40], points: 0 },
];

const jumpStats = (broad: boolean): Stat[] => [
  { id: 'dip', label: 'Knee bend in the dip', unit: '°', good: [75, 118], points: 25,
    high: tip('Bend your knees more', 'Load the spring', 'Bend your knees, then go straight away.', 'No waiting at the bottom.'),
    low: tip('Dip less, go sooner', 'Short and quick', 'Bend only part of the way.', 'Go straight away.') },
  { id: 'arms', label: 'Arm swing', unit: '°', good: [35, 120], points: 25,
    low: tip('Swing your arms from far back', 'Swing big', 'Reach both arms far behind you.', 'Throw them forward and up as you push.') },
  { id: 'legs', label: 'Legs at take-off', unit: '°', good: [152, 180], points: 25,
    low: tip('Push until your legs are straight', 'Push the floor away', 'Push hard against the floor.', 'Your toes leave last.') },
  { id: 'landing', label: 'Knee bend as you land', unit: '°', good: [60, 132], points: 25,
    high: tip('Land softer, bend your knees', 'Land like a cat', 'Land on both feet and let your knees sink.', 'Hold still for a second.') },
  ...(broad ? [{ id: 'distance', label: 'Distance', unit: 'cm', good: [0, 400], points: 0 }] satisfies Stat[] : []),
  { id: 'height', label: 'Height', unit: 'cm', good: [0, 150], points: 0 },
];

/** Good form for a movement from the library, from the same limits the counter was checked with. */
function moveStats(m: Move): Stat[] {
  const steps = m.how.length > 1 ? m.how : [...m.how, m.cue];
  const rules = rulesFor(m), all = rules.reduce((sum, r) => sum + r.points, 0) * (m.kind === 'hold' ? 5 / 3 : 1);
  const held: Stat[] = m.kind === 'hold' ? [{ id: 'held', label: 'Time held', unit: 's', good: [15, 600], points: 40, low: tip('Hold it a little longer', 'A bit longer', 'Breathe out slowly.', 'Count the seconds out loud.', 'Stop when your body starts to sag.') }] : [];
  return [...held, ...rules.map((r): Stat => {
    const points = Math.round((r.points / all) * 100), missed = r.is === 'atMost' ? 'high' : 'low';
    if (r.metric === 'downMs') return { id: 'tempo', label: m.first === 'up' ? 'Time on the way back' : 'Time on the way down', unit: 's', good: [r.value / 1000, 20], points, low: tip(r.cue, 'Slow is strong', 'Take a full second on the way down.', 'Do not drop.') };
    if (r.metric === 'lineOff') return { id: 'line', label: 'Body in one line', unit: '°', good: [0, r.value], points, high: tip(r.cue, 'Straight as a plank', 'Squeeze your stomach and legs.', 'Shoulders, hips and heels make one line.') };
    return { id: 'range', label: `${m.joint[0].toUpperCase()}${m.joint.slice(1)} ${m.kind === 'hold' ? 'in the hold' : m.first === 'down' ? 'at the lowest point' : m.kind === 'cycle' ? 'with the knee up' : 'at the top'}`, unit: '°', good: r.is === 'atMost' ? [0, r.value] : [r.value, 180], points, [missed]: tip(r.cue, 'All the way', ...steps.slice(0, 3)) };
  })];
}

const side = 'Stand side on, 3 to 4 metres from the camera, whole body in the picture.';
const FIRST: MoveId[] = ['pushup', 'squat', 'pullup', 'curlup', 'plank', 'lunge'];
// A shot and a throw have their own finders and their own checks.
const rest = (Object.keys(MOVES) as MoveId[]).filter((id) => !FIRST.includes(id) && id !== 'shot' && id !== 'throw');
const strength = [...FIRST, ...rest].map((id): Skill => {
  const m = MOVES[id] as Move;
  return {
    id, name: m.name, group: 'Strength', noun: m.kind === 'hold' ? ['hold', 'holds'] : ['rep', 'reps'],
    setup: m.view === 'side' ? side.replace('Stand', m.position === 'standing' ? 'Stand' : 'Set up') : 'Face the camera, 3 to 4 metres away, whole body in the picture.',
    stats: moveStats(m), find: (frames) => findReps(frames, m, id),
  };
});

export const SKILLS: Skill[] = [
  { id: 'shot', name: 'Jump shot', group: 'Shooting', noun: ['shot', 'shots'], setup: side, stats: SHOT, find: findShots },
  ...HANDLES,
  { id: 'throw', name: 'Throw', group: 'Throwing', noun: ['throw', 'throws'], setup: side, stats: THROW, find: findThrows },
  { id: 'broadjump', name: 'Broad jump', group: 'Jumps', noun: ['jump', 'jumps'], setup: side, stats: jumpStats(true), find: (f, more) => findJumps(f, 'broadjump', more) },
  { id: 'highjump', name: 'Vertical jump', group: 'Jumps', noun: ['jump', 'jumps'], setup: side, stats: jumpStats(false), find: (f, more) => findJumps(f, 'highjump', more) },
  ...strength,
];
export const skillOf = (id: string): Skill | null => SKILLS.find((s) => s.id === id) ?? null;

/** The movement someone asked for in their own words. Null when it is none of these. */
export function skillFor(text: string): Skill | null {
  const found = findMove(text);
  return found?.as === 'move' ? skillOf(found.id === 'shot' ? 'shot' : found.id) : found?.as === 'jump' ? skillOf(found.exercise) : /\bthrow|pitch|\bpass\b/i.test(text) ? skillOf('throw') : null;
}
