import type { JumpClip, Rep } from '../../../web/src/contract';
import { BROAD_GAME, FAKE_JUMPS } from '../../../web/src/fixtures';
import { DAILY_GOAL, dayOf, newProgress, type Earned, type Progress } from '../../../web/src/learn';
import { J } from '../../../web/src/types';
import type { DayBest, FlowActions, FlowState, Verdict } from '../flow/types';
import type { Day, GoalPath, PathLesson } from './props';

/** Made-up props for every screen, for building and for pictures. Never shown to a player as something measured. */

export const NOW = new Date('2026-12-27T14:05:00');

const nothing = () => {};
export const actions: FlowActions = {
  submit: nothing, newGoal: nothing, openPath: nothing, openLesson: nothing, answerCard: nothing, cardsDone: nothing, placed: nothing, setBodyHeight: nothing,
  setPractice: nothing, startNow: nothing, replay: nothing, sendFilm: nothing, nextJump: nothing, touched: nothing, skipRest: nothing, finish: nothing,
  again: nothing, home: nothing, openYou: nothing, openSettings: nothing, pairCoach: nothing, unpairCoach: nothing, fromStage: nothing, setActive: nothing,
};

const rules = Object.fromEntries(BROAD_GAME.rules.map((r) => [r.metric, r]));
const lesson = (over: Pick<PathLesson, 'id' | 'title' | 'teaches' | 'how' | 'skill'> & Partial<PathLesson>, metrics: string[]): PathLesson => ({
  needs: 'camera', optional: false, xp: 20, place: 'waist', placeWhy: 'Keep one in your ear and tuck the other in your waistband. It rides with your hips, so it feels the whole push.', card: null, ...over,
  spec: { ...BROAD_GAME, title: over.title, goal: over.teaches, sets: 1, repsPerSet: 3, airpods: over.place ?? 'waist', rules: metrics.map((m) => ({ ...rules[m]!, points: Math.round(100 / metrics.length) })) },
});

export const BROAD_PATH: GoalPath = {
  id: 'broad', goal: 'Add 10 cm to my broad jump', title: 'Add 10 cm to my broad jump', exercise: 'broadjump', source: 'on-device-ai',
  why: 'Your arms and a full push add distance before strength does, so we start there.',
  lessons: [
    lesson({ id: 'b1', title: 'Big arm swing', teaches: 'Swing your arms far back before you go', skill: 'arms', place: 'wrist', placeWhy: 'Keep one in your ear and tuck the other under a sweatband or a tight sleeve. It feels how hard your arm swings.',
      how: ['Stand with your feet under your hips.', 'Throw both arms back as you dip.', 'Let them fly forward as you jump.'],
      card: { ask: 'Which arm swing jumps further?', answers: [{ text: 'A small one', skill: 'swing-small' }, { text: 'A big one', skill: 'swing' }], right: 1, because: 'Arms that swing from far back pull the rest of you along.' } }, ['armSwing']),
    lesson({ id: 'b2', title: 'Quick dip', teaches: 'Bend, then go straight away', skill: 'dip', how: ['Drop into the dip.', 'Do not wait at the bottom.', 'Go.'] }, ['extendAngle']),
    lesson({ id: 'b3', title: 'Finish the push', teaches: 'Leave the ground with straight legs', skill: 'legs', how: ['Push the floor away behind you.', 'Straighten your legs all the way.', 'Point your toes as you leave.'] }, ['extendAngle', 'armSwing']),
    lesson({ id: 'b4', title: 'Jump forward, not up', teaches: 'Take off low and long', skill: 'angle', how: ['Lean a little before you push.', 'Look at where you want to land.'] }, ['extendAngle']),
    lesson({ id: 'b5', title: 'Land soft', teaches: 'Bend your knees as you land', skill: 'landing', place: 'ankle', placeWhy: 'Keep one in your ear and tuck the other in your sock. It is closest to the floor, so it feels the landing best.', how: ['Reach your feet out in front.', 'Sink into the landing.'] }, ['landAngle']),
    lesson({ id: 'b6', title: 'The long one', teaches: 'All of it in one jump', skill: 'angle', xp: 40, how: ['Big swing, quick dip, full push.', 'Land soft.'] }, ['armSwing', 'extendAngle', 'landAngle']),
  ],
};

export const HIGH_PATH: GoalPath = {
  ...BROAD_PATH, id: 'high', goal: 'Dunk one day', title: 'Dunk one day', exercise: 'highjump', source: 'saved', note: 'Apple’s AI is not on this phone, so this is a ready-made path.',
  lessons: BROAD_PATH.lessons.slice(0, 5).map((l, i) => ({ ...l, id: `h${i + 1}`, spec: { ...l.spec, exercise: 'highjump' as const } })),
};

const star = (stars: number) => ({ stars, best: stars * 100, xp: 20, times: 1, lastDay: '2026-12-26' });
export const PROGRESS: Progress = { ...newProgress(), xp: 140, streak: 4, bestStreak: 6, lastDay: '2026-12-27', xpDay: '2026-12-27', todayXp: 20, lessons: { b1: star(3), b2: star(2) } };
export const FRESH: Progress = newProgress();

export function daysBack(n: number, trained: (i: number) => boolean): Day[] {
  return Array.from({ length: n }, (_, i) => { const d = new Date(NOW); d.setDate(d.getDate() - (n - 1 - i)); return { day: dayOf(d), trained: trained(n - 1 - i) }; });
}

/** A made-up tracked jump: only the path of the hips is there, which is all the screens draw. */
function clip(n: number, cm: number, over: Partial<Rep>): JumpClip {
  const start = n * 9000, takeoff = start + 900, land = takeoff + 480, top = takeoff + 240;
  const frames = Array.from({ length: 58 }, (_, i) => {
    const t = start + i * 33, k = Math.min(1, Math.max(0, (t - takeoff) / (land - takeoff)));
    const joints = new Array<number>(99).fill(0);
    for (const j of [J.leftHip, J.rightHip]) { joints[j * 3] = (k * cm) / 100; joints[j * 3 + 1] = 0.95 + 4 * 0.29 * (cm / 200) * k * (1 - k); }
    return { t, joints } as unknown as JumpClip['frames'][number];
  });
  const rep: Rep = { ...FAKE_JUMPS[0]!, n, start, bottom: start + 620, end: land + 400, heightCm: 27, distanceCm: cm, takeoffAngle: 33, ...over };
  return { exercise: 'broadjump', rep, frames, takeoff, top, land, heightError: 2, video: null };
}
export const JUMPS: JumpClip[] = [clip(1, 198, { armSwing: 31 }), clip(2, 207, { armSwing: 52 }), clip(3, 212, { armSwing: 61, extendAngle: 168 })];

const third = BROAD_PATH.lessons[2]!;
/** What flow works out for a jump, done here for the made-up ones. */
export function verdictOf(l: PathLesson, rep: Rep): Verdict {
  const rules = l.spec.rules.map((rule) => {
    const value = rep[rule.metric] ?? null;
    return { rule, value, met: value === null ? null : rule.is === 'atMost' ? value <= rule.value : value >= rule.value };
  });
  const missed = rules.filter((r) => r.met === false);
  return { rules, right: rules.every((r) => r.met === null) ? null : !missed.length, worst: missed[0]?.rule ?? null };
}
const ask = { state: 'ask', part: 0, note: null, why: null, again: false, n: null } as const;
export const STATE: FlowState = {
  step: 'answer', loaded: true, practice: false, paths: [BROAD_PATH], path: BROAD_PATH, building: false, lesson: third, answered: null, progress: PROGRESS, earned: null,
  days: [], history: [], pairing: { state: 'none', why: null },
  game: { phase: 'playing', set: 1, rep: 2, score: 160, streak: 2, form: 1, cue: null, last: JUMPS[1]!.rep },
  cue: { text: 'Swing your arms further back', from: 'rule' }, bodyHeightCm: 178, hold: 0, todo: null, count: null, measuring: false, problem: null, restLeft: null, paused: null,
  camera: 'on', airpods: 'on', trouble: { camera: null, airpods: null }, reps: JUMPS.map((j) => j.rep), jumps: JUMPS, jump: JUMPS[2]!, verdict: verdictOf(third, JUMPS[2]!.rep), check: null, moment: 'end',
  coach: ask, before: 207, newBest: true, summary: null,
};
export const at = (n: number, over: Partial<Rep> = {}): Partial<FlowState> => {
  const jump = { ...JUMPS[n]!, rep: { ...JUMPS[n]!.rep, ...over } };
  const jumps = [...JUMPS.slice(0, n), jump];
  return { jump, jumps, reps: jumps.map((j) => j.rep), verdict: verdictOf(third, jump.rep), newBest: false };
};
export const coach = (over: Partial<FlowState['coach']>): Partial<FlowState> => ({ coach: { ...ask, ...over } });

export const EARNED: Earned = { finished: true, measured: true, quality: 0.92, stars: 3, newBest: false, xp: 20, level: 3, leveledUp: false, streak: 5, streakGrew: true, dailyGoalReached: true, unlocked: 'b4' };
export const TODAY = { xp: DAILY_GOAL, goal: DAILY_GOAL };

const day = (back: number) => daysBack(back + 1, () => true)[0]!.day;
export const DAYS = [0, 1, 2, 3, 4, 7, 8, 10, 12, 15, 16, 17, 21].map(day).reverse();
export const HISTORY: DayBest[] = [
  ...[[21, 183], [17, 186], [15, 192], [12, 190], [8, 199], [4, 203], [2, 207], [0, 212]].map(([b, cm]) => ({ day: day(b!), exercise: 'broadjump' as const, cm: cm!, offCm: null })),
  ...[[16, 28], [10, 31], [3, 33]].map(([b, cm]) => ({ day: day(b!), exercise: 'highjump' as const, cm: cm!, offCm: 2 })),
];
/** The whole app on one step. */
export const on = (step: FlowState['step'], over: Partial<FlowState> = {}): FlowState => ({ ...STATE, paths: [BROAD_PATH, HIGH_PATH], days: DAYS, history: HISTORY, step, ...over });
export const NOTE = {
  clear: true, good: 'Your arms swing far back and come through on time.', fix: 'Finish the push before you lift your knees.', why: 'Your feet leave the ground while your knees are still bent, so the last part of the push is lost.', cue: 'Push the floor away',
  moments: [{ t: 620, text: 'Deepest point' }, { t: 900, text: 'Knees still bent' }, { t: 1380, text: 'Landing' }],
};
export const DARK = { ...NOTE, clear: false, good: '', cue: '', moments: [], fix: 'Turn on a light, or stand by a window.', why: 'The film was too dark to see your legs.' };
