import { rulesFor, type JointName, type Move } from '../../moves';
import { inPosition, jointAngle } from '../../moves/body';
import { viewOf } from '../../jump';
import { J, sideJoints, type PoseFrame, type Side } from '../../types';
import { findReps } from '../find';
import { feetSeen, half, hips, lean, middle, minus, place, seenAngle, SIDES, stature } from '../path';
import type { Attempt, Picture, Skill, Stat, Tip } from '../types';

/**
 * A new movement from a few lines: which joint goes from where to where, and what else shows good form. The counter finds the
 * repetitions, the readings below look at one moment of each. Every number is read from the film. Not seen stays null.
 */
export const tip = (cue: string, title: string, ...how: string[]): Tip => ({ cue, title, how });

/** Good form for a movement from the library, from the same limits the counter was checked with. */
export function moveStats(m: Move, quick = false): Stat[] {
  const steps = m.how.length > 1 ? m.how : [...m.how, m.cue];
  // Nobody is asked to slow down where the movement has to be fast.
  const rules = rulesFor(m).filter((r) => !quick || r.metric !== 'downMs'), all = rules.reduce((sum, r) => sum + r.points, 0) * (m.kind === 'hold' ? 5 / 3 : 1);
  const held: Stat[] = m.kind === 'hold' ? [{ id: 'held', label: 'Time held', unit: 's', good: [15, 600], points: 40, low: tip('Hold it a little longer', 'A bit longer', 'Breathe out slowly.', 'Count the seconds out loud.', 'Stop when your body starts to sag.') }] : [];
  return [...held, ...rules.map((r): Stat => {
    const points = Math.round((r.points / all) * 100), missed = r.is === 'atMost' ? 'high' : 'low';
    if (r.metric === 'downMs') return { id: 'tempo', label: m.first === 'up' ? 'Time on the way back' : 'Time on the way down', unit: 's', good: [r.value / 1000, 20], points, low: tip(r.cue, 'Slow is strong', 'Take a full second on the way down.', 'Do not drop.') };
    if (r.metric === 'lineOff') return { id: 'line', label: 'Body in one line', unit: '°', good: [0, r.value], points, high: tip(r.cue, 'Straight as a plank', 'Squeeze your stomach and legs.', 'Shoulders, hips and heels make one line.') };
    return { id: 'range', label: `${m.joint[0].toUpperCase()}${m.joint.slice(1)} ${m.kind === 'hold' ? 'in the hold' : m.first === 'down' ? 'at the lowest point' : m.kind === 'cycle' ? 'with the knee up' : 'at the top'}`, unit: '°', good: r.is === 'atMost' ? [0, r.value] : [r.value, 180], points, [missed]: tip(r.cue, 'All the way', ...steps.slice(0, 3)) };
  })];
}

/** Where the face points on the floor plan, as a direction of length 1. */
function facing(f: PoseFrame): [number, number] | null {
  const ears = half(place(f, J.leftEar), place(f, J.rightEar)), n = place(f, J.nose), x = n[0] - ears[0], z = n[2] - ears[2], l = Math.hypot(x, z);
  return l > 0.04 ? [x / l, z / l] : null;
}
const both = (f: Picture, joint: JointName) => { const v = SIDES.map((s) => seenAngle(f, joint, s)).filter((a) => a !== null); return v.length === 2 ? v : null; };
const wristUp = (f: PoseFrame, side: Side) => f.joints[sideJoints(side).wrist * 3 + 1];
const floor = (f: PoseFrame) => Math.min(...[J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot, J.leftAnkle, J.rightAnkle].map((i) => f.joints[i * 3 + 1]));

/** One picture, one number. `deep` ones need the depth of the picture, which a camera in front of the player only guesses. */
const READ = {
  /** Both knees, the more bent one counts. 180 is straight. */
  knees: { unit: '°', deep: true, read: (f: Picture) => { const k = both(f, 'knee'); return k && Math.min(...k); } },
  /** The straighter knee: the leg that should be long. */
  longLeg: { unit: '°', deep: true, read: (f: Picture) => { const k = both(f, 'knee'); return k && Math.max(...k); } },
  /** The knee of the leg that does the movement. */
  leg: { unit: '°', deep: true, read: (f: Picture, side: Side) => seenAngle(f, 'knee', side) },
  arm: { unit: '°', deep: false, read: (f: Picture, side: Side) => seenAngle(f, 'elbow', side) },
  arms: { unit: '°', deep: false, read: (f: Picture) => { const k = both(f, 'elbow'); return k && (k[0] + k[1]) / 2; } },
  longArm: { unit: '°', deep: false, read: (f: Picture) => { const k = both(f, 'elbow'); return k && Math.max(...k); } },
  /** How far the upper arm is lifted from the body. 90 is level with the shoulder. */
  lift: { unit: '°', deep: false, read: (f: Picture, side: Side) => seenAngle(f, 'shoulder', side) },
  lifts: { unit: '°', deep: false, read: (f: Picture) => { const k = both(f, 'shoulder'); return k && (k[0] + k[1]) / 2; } },
  lean: { unit: '°', deep: true, read: (f: Picture) => lean(f) },
  /** The lower hand above the floor. */
  handLow: { unit: 'cm', deep: false, read: (f: Picture) => (feetSeen(f) ? (Math.min(wristUp(f, 'left'), wristUp(f, 'right')) - floor(f)) * 100 : null) },
  /** How far the elbows are behind the shoulders. */
  elbowsBack: { unit: 'cm', deep: true, read: (f: Picture) => {
    const d = facing(f); if (!d) return null;
    return -SIDES.map((s) => { const j = sideJoints(s), v = minus(place(f, j.elbow), place(f, j.shoulder)); return v[0] * d[0] + v[2] * d[1]; }).reduce((a, b) => a + b, 0) * 50;
  } },
  /** How far the hand is in front of the shoulder. */
  handAhead: { unit: 'cm', deep: true, read: (f: Picture, side: Side) => { const d = facing(f), j = sideJoints(side), v = minus(place(f, j.wrist), place(f, j.shoulder)); return d && (v[0] * d[0] + v[2] * d[1]) * 100; } },
  /** How high the foot of the moving leg is above the other one. */
  footUp: { unit: 'cm', deep: false, read: (f: Picture, side: Side) => { const j = sideJoints(side), o = sideJoints(side === 'left' ? 'right' : 'left'); return feetSeen(f) ? (f.joints[j.ankle * 3 + 1] - f.joints[o.ankle * 3 + 1]) * 100 : null; } },
  /** Lying or sitting: how high the feet are above the seat. */
  feetUp: { unit: 'cm', deep: false, read: (f: Picture) => (feetSeen(f) ? (Math.min(f.joints[J.leftAnkle * 3 + 1], f.joints[J.rightAnkle * 3 + 1]) - hips(f)[1]) * 100 : null) },
} as const satisfies Record<string, { unit: Stat['unit']; deep: boolean; read(f: Picture, side: Side): number | null }>;
export type Reading = keyof typeof READ;

export interface Check { id: string; read: Reading; /** Which moment. The far end when left out. */ at?: 'start' | 'far'; label: string; good: [number, number]; points: number; low?: Tip; high?: Tip }
export interface Drill {
  id: string; name: string; group: Skill['group']; noun: Skill['noun'];
  move: Move;
  /** Fast on purpose: it is never told to slow down. */
  quick?: boolean;
  /** The name of the far end on the time bar, such as "Tucked in". */
  far: string;
  /** What the main angle is called in the table, and the name of its lesson. */
  main: string; title: string;
  checks: Check[];
  /** Leaves out what only looks like it, such as the backswing of a kick. */
  only?: { read: Reading; from: number };
  /** One line for the AI: what it trains and for which sports. */
  trains: string;
}

const side = 'Stand side on, 3 to 4 metres from the camera, whole body in the picture.';
export const setupOf = (m: Move) => (m.view === 'side' ? side.replace('Stand', m.position === 'standing' ? 'Stand' : 'Set up') : 'Face the camera, 3 to 4 metres away, whole body in the picture.');

/** The middle of a few pictures around a moment, so one bad picture does not count. */
function around(frames: Picture[], t: number, read: (f: Picture) => number | null, ms = 70) {
  const v = frames.filter((f) => Math.abs(f.t - t) <= ms).map(read).filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? middle(v) : null;
}
const FROM_FRONT = 60, SHORTEST_HOLD = 3000, WOBBLE = 400;

/** Holds where one side does the work, such as standing on one leg. The side that is nearer to the shape counts, whichever it is. */
function holds(frames: Picture[], d: Drill): Attempt[] {
  const { move } = d, off = (f: Picture, s: Side) => { const a = jointAngle(f, move.joint, s); return a === null ? Infinity : Math.abs(a - move.turn); };
  const spans: { from: number; to: number }[] = [];
  frames.forEach((f, i) => {
    const gaps = SIDES.map((s) => off(f, s)), good = inPosition(f, move.position) && (move.sides === 'either' ? Math.min(...gaps) : Math.max(...gaps)) <= 25;
    if (!good) return;
    const last = spans.at(-1);
    if (last && f.t - frames[last.to].t <= WOBBLE && f.t > frames[last.to].t) last.to = i; else spans.push({ from: i, to: i });
  });
  return spans.filter((s) => frames[s.to].t - frames[s.from].t >= SHORTEST_HOLD).map(({ from, to }): Attempt => {
    const part = frames.slice(from, to + 1), near = (['left', 'right'] as const).map((s) => middle(part.map((f) => off(f, s)))), which: Side = near[0] <= near[1] ? 'left' : 'right', front = viewOf(part).turned > FROM_FRONT;
    const whole = (read: (f: Picture) => number | null) => around(part, part[0].t, read, Infinity);
    return {
      skill: d.id, side: which, frames: part, moments: [{ label: 'Start', t: part[0].t }, { label: 'End', t: part[part.length - 1].t }],
      values: {
        held: (part[part.length - 1].t - part[0].t) / 1000, range: move.view === 'side' && front ? null : whole((f) => seenAngle(f, move.joint, which)),
        ...Object.fromEntries(d.checks.map((c) => [c.id, READ[c.read].deep && front ? null : whole((f) => READ[c.read].read(f, which))])),
      },
    };
  });
}

function reps(frames: Picture[], d: Drill): Attempt[] {
  return findReps(frames, d.move, d.id).flatMap((a): Attempt[] => {
    const [start, far] = a.moments, front = viewOf(a.frames).turned > FROM_FRONT;
    const see = (r: Reading, t: number) => (READ[r].deep && front ? null : around(a.frames, t, (f) => READ[r].read(f, a.side)));
    if (d.only) { const v = see(d.only.read, far.t); if (v !== null && v < d.only.from) return []; }
    return [{ ...a, moments: a.moments.map((m) => (m === far ? { ...m, label: d.far } : m)), values: { ...a.values, ...Object.fromEntries(d.checks.map((c) => [c.id, see(c.read, c.at === 'start' ? start.t : far.t)])) } }];
  });
}

export function skillFrom(d: Drill): Skill {
  const extra = d.checks.reduce((sum, c) => sum + c.points, 0), base = moveStats(d.move, d.quick), room = (100 - extra) / 100;
  let left = 100 - extra;
  const own = base.map((s, i): Stat => {
    const points = i === base.length - 1 ? left : Math.round(s.points * room); left -= points;
    const named = s.id === 'range' ? { label: d.main, ...(s.low ? { low: { ...s.low, title: d.title } } : {}), ...(s.high ? { high: { ...s.high, title: d.title } } : {}) } : {};
    return { ...s, ...named, points };
  });
  return {
    id: d.id, name: d.name, group: d.group, noun: d.noun, setup: setupOf(d.move),
    stats: [...own, ...d.checks.map(({ read, at: _, ...c }): Stat => ({ ...c, unit: READ[read].unit }))],
    find: (frames) => (frames.length < 8 ? [] : d.move.kind === 'hold' ? holds(frames, d) : reps(frames, d)),
  };
}
export { stature };
