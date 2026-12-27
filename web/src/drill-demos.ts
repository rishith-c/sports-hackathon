import { type Demo, DEMOS, filmOf } from './arena/demos';
import { shotTrack } from './arena/tracks';
import { jointAngle } from './moves/body';

/**
 * Examples of the movements that only the planner knows (server/goal/drills.ts), by the name of the movement, so that the made-up
 * player can do them in practice. A shot and a dribble from the gym, and one step of the running example, held still.
 */
const shot = shotTrack('klay'), ms = shot.to - shot.from;
/** Seen from the side, with the right leg closer to the camera, because that is the knee the counter follows. */
const still = () => filmOf(DEMOS.running!, 1, true, 60).reduce((a, f) => (jointAngle(f, 'hip', 'right')! < jointAngle(a, 'hip', 'right')! ? f : a));
let top: ReturnType<typeof still> | null = null;

export const DRILL_DEMOS: Record<string, Demo> = {
  'Basketball shot': { long: (ms + 600) / 1000, pose: (t) => shot.at(shot.from + Math.min(t * 1000, ms)).pose },
  Dribble: DEMOS.pound!,
  'Balance on one leg': { long: 5, pose: () => (top ??= still()) },
};
