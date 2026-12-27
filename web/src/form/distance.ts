import type { MoveId } from '../moves';
import { sideJoints } from '../types';
import type { Attempt, Picture, Stat } from './types';

type Joint = keyof ReturnType<typeof sideJoints>;
type Measure = {
  label: string;
  joint: Joint;
  relative?: Joint;
  kind?: 'dip' | 'hold' | 'reach';
};
type Skill = MoveId | 'broadjump' | 'highjump' | 'pound' | 'crossover' | 'betweenlegs' | 'behindback' | 'inandout';

const wrist: Measure = { label: 'Wrist rise', joint: 'wrist', relative: 'shoulder' };
const dribble: Measure = { label: 'Wrist drop', joint: 'wrist', relative: 'hip' };
const dip: Measure = { label: 'Hip dip', joint: 'hip', relative: 'ankle', kind: 'dip' };
const steady: Measure = { label: 'Hip height change', joint: 'hip', kind: 'hold' };
const hip: Measure = { label: 'Hip drop', joint: 'hip', relative: 'ankle' };
const raise: Measure = { label: 'Ankle lift', joint: 'ankle', relative: 'hip' };
const curl: Measure = { label: 'Shoulder rise', joint: 'shoulder', relative: 'hip' };

// Relative heights cancel movement of the whole body, such as jumping while shooting.
// A throw and a mountain climber travel mainly across the picture, so use 3D separation.
const measures: Record<Skill, Measure> = {
  shot: wrist, throw: { label: 'Wrist reach change', joint: 'wrist', relative: 'shoulder', kind: 'reach' },
  pound: dribble, crossover: dribble, betweenlegs: dribble, behindback: dribble, inandout: dribble,
  broadjump: dip, highjump: dip,
  pushup: { label: 'Shoulder drop', joint: 'shoulder', relative: 'wrist' },
  squat: hip, lunge: hip, curlup: curl, situp: curl,
  plank: steady, sideplank: steady, wallsit: steady, deadhang: { ...steady, relative: 'wrist' },
  pullup: { label: 'Shoulder rise', joint: 'shoulder', relative: 'wrist' },
  dip: { label: 'Shoulder drop', joint: 'shoulder', relative: 'wrist' },
  glutebridge: { label: 'Hip lift', joint: 'hip', relative: 'shoulder' },
  legraise: raise, hangingraise: raise, bicepscurl: wrist, shoulderpress: wrist,
  lateralraise: wrist, jumpingjack: wrist, hinge: { label: 'Shoulder drop', joint: 'shoulder', relative: 'hip' },
  running: { label: 'Knee lift', joint: 'knee', relative: 'hip' },
  climber: { label: 'Knee drive', joint: 'knee', relative: 'shoulder', kind: 'reach' },
};

const measureFor = (skill: string) => Object.hasOwn(measures, skill) ? measures[skill as Skill] : undefined;

export function distanceStat(skill: string): Stat {
  const label = measureFor(skill)?.label ?? 'Body movement';
  return { id: 'bodyRange', label: label + ' (est.)', unit: 'cm', points: 0, good: [0, Number.MAX_VALUE] };
}

function seen(frame: Picture, i: number) {
  const p = i * 3, j = frame.joints;
  return !frame.hidden?.includes(i) && (!frame.picture || frame.picture[p + 2] >= 0.5)
    && Number.isFinite(j[p]) && Number.isFinite(j[p + 1]) && Number.isFinite(j[p + 2]);
}

/** The camera's estimated landmark range, in centimetres. No calibration or ball tracking. */
export function distanceValue(attempt: Attempt): number | null {
  const spec = measureFor(attempt.skill);
  if (!spec || (attempt.side !== 'left' && attempt.side !== 'right')) return null;
  const side = sideJoints(attempt.side), primary = side[spec.joint], anchor = spec.relative && side[spec.relative];
  let frames = attempt.frames;
  if (spec.kind === 'dip') {
    // Stop at the lowest point so a tuck or the landing cannot inflate the dip.
    const at = attempt.moments.find(m => m.label === 'Dip')?.t;
    if (at === undefined || !Number.isFinite(at)) return null;
    frames = frames.filter(f => f.t >= at - 1000 && f.t <= at + 40);
    if (!frames.length || frames[0].t > at - 180 || frames.at(-1)!.t < at - 75) return null;
  }
  if (frames.length < 5 || frames.at(-1)!.t - frames[0].t < 80) return null;
  const raw: number[] = [];
  for (const f of frames) {
    const previous = frames[raw.length - 1];
    if (!Number.isFinite(f.t) || (previous && (f.t <= previous.t || f.t - previous.t > 150))) return null;
    const j = f.joints;
    if (j.length !== 99 || !j.some(v => Number.isFinite(v) && v !== 0)
      || !seen(f, primary) || (anchor !== undefined && !seen(f, anchor))) return null;
    const diff = (axis: number) => j[primary * 3 + axis] - (anchor === undefined ? 0 : j[anchor * 3 + axis]);
    raw.push(spec.kind === 'reach' ? Math.hypot(diff(0), diff(1), diff(2)) : diff(1));
  }

  // Three-frame medians prevent a single bad landmark from setting either extreme.
  const filtered: number[] = [];
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1], b = raw[i], c = raw[i + 1];
    filtered.push(Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)));
  }
  filtered.sort((a, b) => a - b);
  // In a long hold, show the central 90% of heights to suppress brief tracking jitter.
  const trim = spec.kind === 'hold' ? Math.floor(filtered.length * 0.05) : 0;
  const span = filtered[filtered.length - 1 - trim] - filtered[trim];
  return Number.isFinite(span) && span <= 3 ? Math.round(span * 100) : null;
}
