import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { CompleteScreen } from './Complete';
import { Still, T } from './parts';
import * as s from './samples';
import { Screens } from './Screens';
import { color, hue, size, space } from './theme';

/** The real app, held on one step with made-up data. */
const app = (...a: Parameters<typeof s.on>) => <Screens state={s.on(...a)} actions={s.actions} now={s.NOW} sound onSound={() => {}} />;
const answer = (over: Partial<typeof s.STATE>) => app('answer', over);
const complete = (over: Partial<Parameters<typeof CompleteScreen>[0]> = {}) => (
  <CompleteScreen title="Finish the push" earned={s.EARNED} today={s.TODAY} days={s.daysBack(7, (i) => i < 5)} jumps={s.JUMPS} opened="Jump forward, not up" practice={false} clean={null}
    best={{ jump: s.JUMPS[2]!, isNew: true, words: '5 cm further than your best before' }} onDone={() => {}} onAgain={() => {}} {...over} />
);
const first = s.BROAD_PATH.lessons[0]!;
const setup = (over: Partial<typeof s.STATE>) => app('setup', { reps: [], jumps: [], jump: null, ...over });
const jump = (over: Partial<typeof s.STATE>) => app('jump', { reps: s.STATE.reps.slice(0, 1), ...over });

/** Every screen in every state it can be in, by name. */
export const GALLERY = {
  opening: () => app('path', { loaded: false }),
  goal: () => app('goal', { paths: [] }),
  'goal-more': () => app('goal'),
  building: () => app('building', { building: true, path: { ...s.BROAD_PATH, lessons: s.BROAD_PATH.lessons.slice(0, 3) } }),
  'building-start': () => app('building', { building: true, path: null }),
  'building-saved': () => app('building', { building: false, path: s.HIGH_PATH }),
  path: () => app('path'),
  'path-new': () => app('path', { progress: s.FRESH }),
  'path-practice': () => app('path', { practice: true }),
  'path-saved': () => app('path', { path: s.HIGH_PATH }),
  card: () => app('cards', { lesson: first }),
  'card-right': () => app('cards', { lesson: first, answered: 1 }),
  'card-wrong': () => app('cards', { lesson: first, answered: 0 }),
  how: () => app('cards'),
  place: () => app('place', { lesson: first }),
  'place-looking': () => app('place', { airpods: 'looking' }),
  'place-refused': () => app('place', { airpods: 'off', trouble: { camera: null, airpods: 'Motion is not allowed. You can turn it on in Settings.' } }),
  height: () => app('place', { bodyHeightCm: null }),
  'setup-in': () => setup({ todo: 'step-in' }),
  'setup-feet': () => setup({ todo: 'show-feet' }),
  'setup-hold': () => setup({ todo: null, hold: 0.6 }),
  'setup-count': () => setup({ todo: null, hold: 1, count: 2 }),
  'setup-refused': () => setup({ camera: 'off', trouble: { camera: 'The camera is not allowed. You can turn it on in Settings.', airpods: null } }),
  jump: () => jump({}),
  'jump-measuring': () => jump({ measuring: true }),
  'jump-again': () => jump({ problem: 'Your feet were out of the picture. Take one step back.' }),
  'jump-lost': () => jump({ paused: 'lost' }),
  'answer-right': () => answer({}),
  'answer-missed': () => answer(s.at(0)),
  'answer-unseen': () => answer(s.at(0, { armSwing: null, extendAngle: null, distanceCm: null })),
  'answer-astra': () => answer({ ...s.at(1), ...s.coach({ state: 'watching', n: 2 }) }),
  'answer-practice': () => answer({ ...s.at(1), practice: true, ...s.coach({ state: 'off' }) }),
  coach: () => app('coach', s.coach({ state: 'done', note: s.NOTE, n: 3 })),
  'coach-sending': () => app('coach', s.coach({ state: 'sending', part: 0.6, n: 3 })),
  'coach-unclear': () => app('coach', s.coach({ state: 'done', note: s.DARK, n: 3 })),
  'coach-failed': () => app('coach', s.coach({ state: 'failed', why: 'Your Mac did not answer.', again: true, n: 3 })),
  rest: () => app('rest', { restLeft: 24, reps: s.STATE.reps.slice(0, 2) }),
  complete: () => complete(),
  'complete-close': () => complete({ earned: { ...s.EARNED, stars: 0, xp: 4, streakGrew: false, unlocked: null }, opened: null, today: { xp: 14, goal: 30 }, best: { jump: s.JUMPS[2]!, isNew: false, words: null } }),
  'complete-early': () => complete({ earned: { ...s.EARNED, finished: false, stars: 0, xp: 0 }, opened: null, best: null }),
  'complete-unmeasured': () => complete({ earned: { ...s.EARNED, measured: false, stars: 0, xp: 0 }, opened: null, best: null }),
  you: () => app('you'),
  'you-new': () => app('you', { progress: s.FRESH, days: [], history: [] }),
  settings: () => app('settings'),
  'settings-failed': () => app('settings', { pairing: { state: 'failed', why: 'No Mac answered at that address.' } }),
  'settings-paired': () => app('settings', { pairing: { state: 'paired', why: null } }),
} satisfies Record<string, () => ReactNode>;
export type GalleryName = keyof typeof GALLERY;
export const GALLERY_NAMES = Object.keys(GALLERY) as GalleryName[];

/** Shows one screen, finished and holding still unless `moving`. It says that the data is made up. */
export function Gallery({ name, moving = false }: { name: GalleryName; moving?: boolean }) {
  const screen = GALLERY[name] ?? GALLERY.path;
  return (
    <Still.Provider value={!moving}>
      <View style={styles.all} key={name}>
        {screen()}
        <View pointerEvents="none" style={styles.tag}><T kind="small" style={styles.words}>Sample data</T></View>
      </View>
    </Still.Provider>
  );
}

const styles = StyleSheet.create({
  /** Blue stands in for the 3D court, which App draws behind the screens. */
  all: { flex: 1, backgroundColor: color.court },
  tag: { position: 'absolute', top: 0, alignSelf: 'center', backgroundColor: hue.gold.fill, paddingHorizontal: space.x8, borderBottomLeftRadius: size.corner / 2, borderBottomRightRadius: size.corner / 2 },
  words: { color: hue.gold.onFill },
});
