import { J, sideJoints, type PoseFrame, type Side } from '../types';
import { Film, half, hips, lean, middle, minus, place, seenAngle, SIDES } from './path';
import type { Attempt, Picture, Skill, Stat, Tip } from './types';

// Practice targets for these drills, not measurements of a professional player.
const drills = [
  ['pound', 'Pound dribble', 'Push straight down beside one foot.', 80, 12],
  ['crossover', 'Crossover', 'Switch hands in front of your knees.', 65, 5],
  ['betweenlegs', 'Between the legs', 'Step forward and switch hands under your leg.', 60, 5],
  ['behindback', 'Behind the back', 'Turn a little so both wrists stay in view.', 60, 10],
  ['inandout', 'In and out', 'Move the ball in and out with one hand.', 70, 10],
] as const;

const tip = (cue: string, title: string, ...how: string[]): Tip => ({ cue, title, how });

function stats(instruction: string, pace: number, height: number): Stat[] {
  return [
    { id: 'handTop', label: 'Wrist above hips at the top', unit: 'cm', good: [-100, height], points: 25,
      high: tip('Keep the bounce low', 'Control the bounce', instruction, 'Meet the ball near your hips or lower.') },
    { id: 'kneeBend', label: 'Knee bend at the push', unit: '°', good: [95, 155], points: 20,
      low: tip('Rise a little', 'Room to move', 'Lift your hips a little.', 'Keep a bend in your knees.'),
      high: tip('Bend your knees a little more', 'Get low', 'Set your feet apart.', 'Sit back a little as you push.') },
    { id: 'lean', label: 'Back tilt from upright', unit: '°', good: [0, 40], points: 10,
      high: tip('Lift your chest', 'Stay balanced', 'Bend at the knees.', 'Keep your chest up while you dribble.') },
    { id: 'faceDown', label: 'Face tilted down', unit: '°', good: [0, 30], points: 10,
      high: tip('Look ahead', 'Eyes up', 'Pick a spot on the wall ahead.', 'Keep looking at it for three pushes.') },
    { id: 'rhythm', label: 'Hand pushes per minute', unit: '/min', good: [pace, 220], points: 20,
      low: tip('Pick up the beat', 'Build a rhythm', instruction, 'Try three pushes a little closer together.'),
      high: tip('Slow the beat a little', 'Find control', 'Give each bounce a little more time.', 'Try three smooth pushes.') },
    { id: 'variation', label: 'Change in time between pushes', unit: 's', good: [0, 0.1], points: 15,
      high: tip('Keep a steady beat', 'Even bounces', 'Count one, two, three out loud.', 'Push once on each beat.') },
  ];
}

export const HANDLES: Skill[] = drills.map(([id, name, instruction, pace, height]) => ({
  id, name, group: 'Handles', noun: ['push', 'pushes'],
  setup: 'Stand at an angle with both hands in view. The camera counts hand pushes only.',
  stats: stats(instruction, pace, height),
  find: (frames) => findPushes(id, frames),
}));

function visible(f: Picture, ...ids: number[]) {
  // A zero-filled picture has no body, but individual coordinates can be zero.
  return f.joints.some((v) => Number.isFinite(v) && v !== 0)
    && ids.every((i) => !f.hidden?.includes(i) && place(f, i).every(Number.isFinite));
}

/** Nose relative to the ears. This measures the face direction, never eye gaze. */
function faceDown(f: Picture): number | null {
  if (!visible(f, J.nose, J.leftEar, J.rightEar)) return null;
  const a = place(f, J.leftEar), b = place(f, J.rightEar);
  const [x, y, z] = minus(place(f, J.nose), half(a, b));
  if (Math.hypot(...minus(a, b)) < 0.04 || Math.hypot(x, y, z) < 0.04 || z < -0.03) return null;
  return Math.max(0, Math.atan2(-y, Math.hypot(x, z)) * 180 / Math.PI);
}

interface Push {
  side: Side;
  start: number;
  bottom: number;
  end: number;
  depth: number;
  height: number;
}

// A dip needs a sustained drop and recovery relative to the hips. This
// removes most of the motion of the whole player when they move up and down.
const DROP = 0.09; // metres
const GAP = 150; // ms without a picture
function consecutive(a: PoseFrame, b: PoseFrame) {
  const dt = b.t - a.t;
  return dt > 0 && dt <= GAP;
}

function inView(frames: PoseFrame[], side: Side, offset: number): Push[] {
  if (frames.length < 5) return [];
  const wrist = sideJoints(side).wrist;
  const hand = (f: PoseFrame) => f.joints[wrist * 3 + 1];
  const relative = (f: PoseFrame) => hand(f) - hips(f)[1];
  const path = new Film(frames).path(relative, 25);
  const y = frames.map((f) => path.at(f.t));
  const found: Push[] = [];
  // Search left and right only as far as the next distinct change in direction.
  function top(low: number, step: number) {
    let best = low;
    for (let j = low + step; j >= 0 && j < y.length; j += step) {
      if (Math.abs(frames[j].t - frames[low].t) > 700 || y[j] < y[best] - DROP / 2) break;
      if (y[j] > y[best] + 0.002) best = j;
    }
    return best;
  }
  for (let i = 2; i < frames.length - 2; i++) {
    if (y[i] >= y[i - 1] || y[i] > y[i + 1] || y[i] > 0.1) continue;
    const a = top(i, -1), b = top(i, 1);
    const depth = Math.min(y[a], y[b]) - y[i];
    if (!Number.isFinite(depth) || depth < DROP || i - a < 2 || b - i < 2) continue;
    if (frames[i].t - frames[a].t < 80 || frames[b].t - frames[i].t < 80) continue;
    // Moving the hips alone (for example standing up with hands on a bench)
    // changes the relative height even when the hands stay put.
    if (Math.min(hand(frames[a]), hand(frames[b])) - hand(frames[i]) < DROP / 2) continue;
    // One bad wrist landmark can become a smooth valley after filtering.
    if (Math.min(relative(frames[i - 1]), relative(frames[i + 1])) > Math.min(y[a], y[b]) - DROP / 2) continue;
    found.push({ side, start: a + offset, bottom: i + offset, end: b + offset, depth, height: y[a] });
  }
  return found;
}

function strokes(frames: Picture[], side: Side) {
  const out: Push[] = [], wrist = sideJoints(side).wrist;
  let start = 0;
  for (let i = 0; i <= frames.length; i++) {
    const f = frames[i];
    const seen = f && Number.isFinite(f.t) && visible(f, wrist, J.leftHip, J.rightHip);
    if (seen && (i === start || consecutive(frames[i - 1], f))) continue;
    out.push(...inView(frames.slice(start, i), side, start));
    start = seen ? i : i + 1;
  }
  return out;
}

/** Both hands must stay visible across a hand change. A camera restart can
 * reuse earlier times, so check every picture before merging or timing pushes. */
function interval(frames: Picture[], prev: Push, next: Push): number | null {
  const dt = frames[next.bottom].t - frames[prev.bottom].t;
  if (dt < 0 || dt > 1250) return null;
  const wrists = prev.side === next.side ? [sideJoints(next.side).wrist] : [J.leftWrist, J.rightWrist];
  for (let j = prev.bottom; j <= next.bottom; j++) {
    if (j > prev.bottom && !consecutive(frames[j - 1], frames[j])) return null;
    if (!visible(frames[j], J.leftHip, J.rightHip, ...wrists)) return null;
  }
  return dt;
}

function findPushes(skill: string, frames: Picture[]): Attempt[] {
  const pushes: Push[] = [];
  // When the other hand follows the same push, use the larger excursion once.
  for (const p of SIDES.flatMap((s) => strokes(frames, s)).sort((a, b) => a.bottom - b.bottom)) {
    const last = pushes.at(-1);
    if (!last || frames[p.bottom].t - frames[last.bottom].t >= 190 || interval(frames, last, p) === null) pushes.push(p);
    else if (p.depth > last.depth) pushes[pushes.length - 1] = p;
  }

  // A gap or a rest starts a new rhythm. A single push has no measured beat.
  const intervals = pushes.map((p, i) => i === 0 ? null : interval(frames, pushes[i - 1], p));
  return pushes.map((p, i) => {
    const f = frames[p.bottom];
    const knees = SIDES.map((s) => {
      const { knee, ankle } = sideJoints(s);
      return visible(f, knee, ankle) ? seenAngle(f, 'knee', s) : null;
    }).filter((k) => k !== null);
    // Use two neighbouring intervals in this run, including at either end.
    const k = intervals[i] == null ? i + 1 : intervals[i + 1] == null ? i - 1 : i;
    const a = intervals[k], b = intervals[k + 1], beat = intervals[i] ?? intervals[i + 1];
    return {
      skill, side: p.side, frames: frames.slice(p.start, p.end + 1),
      moments: [{ label: 'Top', t: frames[p.start].t }, { label: 'Push', t: f.t }, { label: 'Return', t: frames[p.end].t }],
      values: {
        handTop: p.height * 100, kneeBend: knees.length ? middle(knees) : null,
        lean: visible(f, J.leftShoulder, J.rightShoulder) ? lean(f) : null,
        faceDown: faceDown(f), rhythm: beat == null ? null : 60_000 / beat,
        variation: a == null || b == null ? null : Math.abs(a - b) / 1000,
      },
    };
  });
}
