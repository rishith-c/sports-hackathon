import type { Exercise, Rule } from '../contract';
import type { Move } from './move';

const reps = (m: Omit<Move, 'kind' | 'straight' | 'sides'> & Partial<Move>): Move => ({ kind: 'reps', straight: false, sides: 'both', ...m });
const hold = (m: Omit<Move, 'kind' | 'rest' | 'sides' | 'joint' | 'first'> & Partial<Move>): Move => ({ kind: 'hold', joint: 'hip', rest: m.turn, first: 'down', sides: 'both', ...m });

/** The angles are starting values chosen by hand. Nobody has checked them on real people yet. */
export const MOVES = {
  pushup: reps({
    name: 'Push-up', joint: 'elbow', rest: 165, turn: 90, first: 'down', position: 'faceDown', straight: true, view: 'side', cue: 'Go lower',
    how: ['Hands just wider than your shoulders.', 'Body in one line.', 'Lower until your elbows are at a right angle.'],
  }),
  squat: reps({
    name: 'Squat', joint: 'knee', rest: 170, turn: 95, first: 'down', position: 'standing', view: 'side', cue: 'Sit deeper',
    how: ['Feet as wide as your shoulders.', 'Sit back, as if onto a chair.', 'Keep your heels down.'],
  }),
  curlup: reps({
    name: 'Curl-up', joint: 'hip', rest: 130, turn: 105, first: 'up', position: 'faceUp', view: 'side', cue: 'Curl up a little higher',
    how: ['Lie on your back with your knees bent.', 'Lift your head and shoulders, not your whole back.', 'Lower slowly.'],
  }),
  situp: reps({
    name: 'Sit-up', joint: 'hip', rest: 130, turn: 60, first: 'up', position: 'faceUp', view: 'side', cue: 'Come all the way up',
    how: ['Lie on your back with your knees bent.', 'Sit up until your chest is near your thighs.', 'Lower slowly.'],
  }),
  plank: hold({
    name: 'Plank', turn: 175, position: 'faceDown', straight: true, view: 'side', cue: 'Hips back in line',
    how: ['Rest on your forearms or hands.', 'Shoulders, hips and heels in one line.', 'Keep breathing.'],
  }),
  sideplank: hold({
    name: 'Side plank', turn: 175, position: 'side', straight: true, view: 'front', cue: 'Lift your hips',
    how: ['Lie on your side on one forearm.', 'Lift your hips until your body is straight.', 'Keep breathing.'],
  }),
  pullup: reps({
    name: 'Pull-up', joint: 'elbow', rest: 165, turn: 90, first: 'up', position: 'hanging', view: 'front', cue: 'Pull higher',
    how: ['Hang with straight arms.', 'Pull until your chin is over the bar.', 'Lower all the way down.'],
  }),
  deadhang: hold({
    name: 'Dead hang', joint: 'elbow', turn: 170, position: 'hanging', straight: false, view: 'front', cue: 'Straighten your arms',
    how: ['Hold the bar with both hands.', 'Hang with straight arms.', 'Keep breathing.'],
  }),
  lunge: reps({
    name: 'Lunge', joint: 'knee', rest: 170, turn: 95, first: 'down', position: 'standing', view: 'side', cue: 'Drop a little lower',
    how: ['Take a long step.', 'Lower until both knees are bent.', 'Push back up.'],
  }),
  glutebridge: reps({
    name: 'Glute bridge', joint: 'hip', rest: 125, turn: 172, first: 'up', position: 'faceUp', view: 'side', cue: 'Lift your hips higher',
    how: ['Lie on your back with your knees bent.', 'Lift your hips until shoulders, hips and knees line up.', 'Lower slowly.'],
  }),
  legraise: reps({
    name: 'Leg raise', joint: 'hip', rest: 170, turn: 95, first: 'up', position: 'faceUp', view: 'side', cue: 'Lift your legs higher',
    how: ['Lie on your back with straight legs.', 'Lift your legs until they point up.', 'Lower slowly, without dropping.'],
  }),
  wallsit: hold({
    name: 'Wall sit', joint: 'knee', turn: 95, position: 'sitting', straight: false, view: 'side', cue: 'Slide down a little',
    how: ['Lean your back on a wall.', 'Slide down until your knees are at a right angle.', 'Stay there.'],
  }),
  dip: reps({
    name: 'Dip', joint: 'elbow', rest: 165, turn: 95, first: 'down', position: 'standing', view: 'side', cue: 'Go a little lower',
    how: ['Hold yourself up on bars or a steady bench.', 'Lower until your elbows are at a right angle.', 'Push back up.'],
  }),
  bicepscurl: reps({
    name: 'Biceps curl', joint: 'elbow', rest: 160, turn: 50, first: 'up', position: 'standing', sides: 'either', view: 'side', cue: 'Curl all the way up',
    how: ['Elbows close to your body.', 'Curl up to your shoulders.', 'Lower slowly.'],
  }),
  shoulderpress: reps({
    name: 'Shoulder press', joint: 'elbow', rest: 70, turn: 165, first: 'up', position: 'standing', view: 'front', cue: 'Push all the way up',
    how: ['Start with your hands at your shoulders.', 'Push up until your arms are straight.', 'Lower slowly.'],
  }),
  lateralraise: reps({
    name: 'Lateral raise', joint: 'shoulder', rest: 15, turn: 85, first: 'up', position: 'standing', view: 'front', cue: 'Lift to shoulder height',
    how: ['Arms at your sides.', 'Lift them out to shoulder height.', 'Lower slowly.'],
  }),
  jumpingjack: reps({
    name: 'Jumping jack', joint: 'shoulder', rest: 20, turn: 155, first: 'up', position: 'standing', view: 'front', cue: 'Arms all the way up',
    how: ['Jump your feet apart and swing your arms up.', 'Jump back together.', 'Find a steady rhythm.'],
  }),
  hinge: reps({
    name: 'Hip hinge', joint: 'hip', rest: 172, turn: 100, first: 'down', position: 'standing', view: 'side', cue: 'Push your hips further back',
    how: ['Soft knees, flat back.', 'Push your hips back and lean forward.', 'Stand up tall.'],
  }),
  climber: {
    name: 'Mountain climber', kind: 'cycle', joint: 'hip', rest: 170, turn: 95, first: 'up', position: 'faceDown', straight: false, sides: 'either', view: 'side', cue: 'Bring your knees further in',
    how: ['Start at the top of a push-up.', 'Drive one knee to your chest, then the other.', 'Keep your hips low.'],
  },
  running: {
    name: 'Running on the spot', kind: 'cycle', joint: 'hip', rest: 170, turn: 115, first: 'up', position: 'standing', straight: false, sides: 'either', view: 'side', cue: 'Lift your knees higher',
    how: ['Stand side on to the camera.', 'Run on the spot with light, quick steps.', 'Lean forward a little, from your ankles.'],
  },
  throw: reps({
    name: 'Overhead throw', joint: 'shoulder', rest: 25, turn: 145, first: 'up', position: 'standing', sides: 'either', view: 'side', cue: 'Reach higher',
    how: ['Stand side on, with nothing breakable near you.', 'Bring your arm up and over.', 'Follow through and let your arm drop.'],
  }),
  hangingraise: reps({
    name: 'Hanging leg raise', joint: 'hip', rest: 165, turn: 90, first: 'up', position: 'hanging', view: 'side', cue: 'Lift your legs higher',
    how: ['Hang from the bar with straight arms.', 'Lift your legs until they point forward.', 'Lower slowly, without swinging.'],
  }),
  shot: reps({
    name: 'Basketball shot', joint: 'elbow', rest: 85, turn: 165, first: 'up', position: 'standing', sides: 'either', view: 'side', cue: 'Finish with a straight arm',
    how: ['Stand side on to the camera.', 'Push up and out until your shooting arm is straight.', 'Hold your follow-through for a moment.'],
  }),
} satisfies Record<string, Move>;
export type MoveId = keyof typeof MOVES;

/** These drills have a distinct return even for a short attempt.
 * A live lesson and a recorded clip should count the same attempts. */
const partials = ['pushup', 'squat', 'pullup', 'situp', 'dip', 'curlup', 'glutebridge'] as const;
export function countsAttempts(skill: string | Move): boolean {
  return partials.some(id => id === skill || MOVES[id] === skill);
}

/** What someone asked for. Null from `findMove` means it is not known here, so ask the AI for a Move. */
export type Found =
  | { as: 'move'; id: MoveId; move: Move }
  /** Jumps are measured by reps.ts. */
  | { as: 'jump'; exercise: Extract<Exercise, 'broadjump' | 'highjump'> }
  /** One camera cannot measure it. Say why, and offer the closest move. */
  | { as: 'no'; why: string; closest: MoveId };

const NAMES: Record<MoveId, string[]> = {
  pushup: ['push up', 'press up', 'knee push up', 'incline push up'],
  squat: ['squat', 'air squat', 'body weight squat', 'goblet squat'],
  curlup: ['curl up', 'crunch', 'crunches', 'ab curl', 'abs'],
  situp: ['sit up'],
  plank: ['plank', 'planking', 'front plank', 'forearm plank', 'high plank'],
  sideplank: ['side plank'],
  pullup: ['pull up', 'chin up', 'pullup bar'],
  deadhang: ['dead hang', 'bar hang', 'hang', 'hanging'],
  lunge: ['lunge', 'split squat', 'reverse lunge', 'walking lunge'],
  glutebridge: ['glute bridge', 'hip bridge', 'bridge', 'hip thrust', 'glute'],
  legraise: ['leg raise', 'leg lift', 'lying leg raise'],
  wallsit: ['wall sit', 'wall squat'],
  dip: ['dip', 'tricep dip', 'triceps dip', 'bench dip'],
  bicepscurl: ['bicep curl', 'biceps curl', 'arm curl', 'dumbbell curl', 'hammer curl', 'curl', 'bicep', 'biceps'],
  shoulderpress: ['shoulder press', 'overhead press', 'military press'],
  lateralraise: ['lateral raise', 'side raise', 'arm raise'],
  jumpingjack: ['jumping jack', 'star jump'],
  hinge: ['hip hinge', 'deadlift', 'dead lift', 'romanian deadlift', 'good morning'],
  climber: ['mountain climber'],
  running: ['running', 'run', 'running form', 'run on the spot', 'run in place', 'jog', 'jogging', 'high knees', 'sprint', 'sprinting', 'stride'],
  hangingraise: ['hanging leg raise', 'hanging knee raise', 'knee raise', 'toes to bar', 'leg tuck'],
  shot: ['basketball shot', 'basketball', 'jump shot', 'jumper', 'free throw', 'three pointer', 'shooting form', 'shot', 'my shot', 'shooting', 'shoot', 'follow through', 'layup'],
  throw: ['throw', 'throwing', 'arm motion', 'throwing motion', 'pitch', 'pitching', 'serve', 'tennis serve', 'volleyball serve', 'quarterback', 'overhead throw', 'shot put', 'javelin'],
};
const JUMPS = {
  broadjump: ['broad jump', 'long jump', 'standing long jump', 'jump further', 'jump farther'],
  highjump: ['high jump', 'vertical jump', 'vertical', 'jump', 'jumping', 'jump higher', 'box jump', 'squat jump', 'jump squat', 'dunk', 'rebound'],
} as const;
const REFUSED: { names: string[]; why: string; closest: MoveId }[] = [
  { names: ['calf raise', 'heel raise', 'toe raise'], why: 'Your heels move only a few centimetres, too little for one camera to measure well.', closest: 'squat' },
  { names: ['grip', 'grip strength', 'wrist curl', 'forearm curl', 'finger', 'hand gripper'], why: 'The camera cannot see grip or small wrist movements.', closest: 'deadhang' },
  { names: ['neck', 'neck curl', 'neck stretch', 'chin tuck'], why: 'Neck movements are too small to measure safely with one camera.', closest: 'plank' },
  { names: ['breathing', 'breath', 'meditation', 'heart rate'], why: 'A camera cannot measure your breathing or heart rate.', closest: 'plank' },
  { names: ['jump rope', 'skipping rope', 'skipping', 'rope skipping'], why: 'The hops are too small and quick for one camera.', closest: 'jumpingjack' },
  { names: ['burpee'], why: 'A burpee is several movements in one, and this app measures one at a time.', closest: 'pushup' },
  { names: ['swim', 'swimming'], why: 'The camera has to see your whole body, and it cannot in the water.', closest: 'plank' },
  { names: ['cycling', 'biking', 'bike'], why: 'You would ride out of the picture.', closest: 'running' },
  { names: ['marathon', 'five k', '5k', '10k', 'mile'], why: 'You would run out of the picture. On the spot, the camera can check your running form.', closest: 'running' },
];

/** "Pull-Ups" and "pull up" both become "pull up". */
function words(text: string): string[] {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
    .map((w) => (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

const key = (text: string) => words(text).join('');
const INDEX = new Map<string, Found>();
for (const id of Object.keys(NAMES) as MoveId[]) for (const n of [MOVES[id].name, id, ...NAMES[id]]) INDEX.set(key(n), { as: 'move', id, move: MOVES[id] });
for (const exercise of ['broadjump', 'highjump'] as const) for (const n of [exercise, ...JUMPS[exercise]]) INDEX.set(key(n), { as: 'jump', exercise });
for (const { names, why, closest } of REFUSED) for (const n of names) INDEX.set(key(n), { as: 'no', why, closest });

/** True when the words differ by one letter: changed, missing, extra, or two swapped. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}

/** Finds the movement in a goal such as "improve my pull ups". The longest name wins, so a jump shot is not a jump. */
export function findMove(text: string): Found | null {
  const w = words(text);
  let best: Found | null = null, length = 0, guess: Found | null = null, guessLength = 0;
  for (let from = 0; from < w.length; from++) {
    for (let to = from + 1; to <= Math.min(w.length, from + 4); to++) {
      const part = w.slice(from, to).join('');
      const found = INDEX.get(part);
      if (found) { if (part.length > length) { best = found; length = part.length; } continue; }
      // Forgive a typing mistake, but only in longer names, where it cannot turn one exercise into another.
      if (part.length < 5 || part.length <= guessLength) continue;
      for (const [name, f] of INDEX) if (name.length >= 6 && name[0] === part[0] && nearly(part, name)) { guess = f; guessLength = part.length; break; }
    }
  }
  return length >= guessLength ? best : guess;
}

/** Done fast on purpose, so nobody is asked to slow down. */
const QUICK = new Set<Move>([MOVES.throw, MOVES.jumpingjack, MOVES.shot]);

/** Fair starting rules for a move, for when there is no AI to write them. They add up to 100 points. */
export function rulesFor(move: Move): Rule[] {
  const line: Rule = { metric: 'lineOff', is: 'atMost', value: 15, cue: move.kind === 'hold' ? move.cue : 'Keep your body in one line', points: 100 };
  // The camera reads a little less bend than there is, so the limit sits a fifth of the way back from the ideal angle.
  const slack = Math.max(8, Math.round(Math.abs(move.rest - move.turn) / 5));
  const far: Rule = move.turn < move.rest || move.kind === 'hold'
    ? { metric: 'lowAngle', is: 'atMost', value: Math.min(180, move.turn + slack), cue: move.cue, points: 100 }
    : { metric: 'lowAngle', is: 'atLeast', value: move.turn - slack, cue: move.cue, points: 100 };
  if (move.kind === 'hold') {
    if (move.straight) return [line];
    // Arms or legs that must stay straight are held above an angle, a wall sit below one.
    return [move.turn > 140 ? { ...far, is: 'atLeast', value: move.turn - 15 } : far];
  }
  if (move.kind === 'cycle' || QUICK.has(move)) return [far];
  const slow: Rule = { metric: 'downMs', is: 'atLeast', value: 700, cue: 'Slower, with control', points: move.straight ? 20 : 40 };
  return move.straight ? [{ ...far, points: 50 }, { ...line, points: 30 }, slow] : [{ ...far, points: 60 }, slow];
}
