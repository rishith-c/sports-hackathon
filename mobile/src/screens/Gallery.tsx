import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AnswerScreen } from './Answer';
import { CompleteScreen } from './Complete';
import { Still, T } from './parts';
import { PathScreen } from './Path';
import * as s from './samples';
import { color, hue, size, space } from './theme';

const court = (screen: ReactNode) => <View style={styles.court}>{screen}</View>;
const answer = (over: Partial<typeof s.STATE>) => court(<AnswerScreen state={{ ...s.STATE, ...over }} actions={s.actions} />);
const path = (progress: typeof s.PROGRESS, practice = false) => <PathScreen path={s.BROAD_PATH} progress={progress} now={s.NOW} practice={practice} paths={[s.BROAD_PATH, s.HIGH_PATH]} onStart={() => {}} onOpen={() => {}} onNew={() => {}} onYou={() => {}} />;
const complete = (over: Partial<Parameters<typeof CompleteScreen>[0]> = {}) => (
  <CompleteScreen title="Finish the push" earned={s.EARNED} today={s.TODAY} days={s.daysBack(7, (i) => i < 5)} jumps={s.JUMPS} opened="Jump forward, not up" practice={false}
    best={{ jump: s.JUMPS[2]!, isNew: true, words: '5 cm further than your best before' }} onDone={() => {}} onAgain={() => {}} {...over} />
);

/** Every screen in every state it can be in, by name, with made-up props. */
export const GALLERY = {
  path: () => path(s.PROGRESS),
  'path-new': () => path(s.FRESH),
  'path-practice': () => path(s.PROGRESS, true),
  'answer-right': () => answer({}),
  'answer-missed': () => answer(s.at(0)),
  'answer-unseen': () => answer(s.at(0, { armSwing: null, extendAngle: null, distanceCm: null })),
  'answer-astra': () => answer({ ...s.at(1), ...s.coach({ state: 'watching', n: 2 }) }),
  'answer-practice': () => answer({ ...s.at(1), practice: true, ...s.coach({ state: 'off' }) }),
  complete: () => complete(),
  'complete-close': () => complete({ earned: { ...s.EARNED, stars: 0, xp: 4, streakGrew: false, unlocked: null }, opened: null, today: { xp: 14, goal: 30 }, best: { jump: s.JUMPS[2]!, isNew: false, words: null } }),
  'complete-early': () => complete({ earned: { ...s.EARNED, finished: false, stars: 0, xp: 0 }, opened: null, best: null }),
  'complete-unmeasured': () => complete({ earned: { ...s.EARNED, measured: false, stars: 0, xp: 0 }, opened: null, best: null }),
} satisfies Record<string, () => ReactNode>;
export type GalleryName = keyof typeof GALLERY;
export const GALLERY_NAMES = Object.keys(GALLERY) as GalleryName[];

/** Shows one screen, finished and holding still unless `moving`. It says that the data is made up. */
export function Gallery({ name, moving = false }: { name: GalleryName; moving?: boolean }) {
  return (
    <Still.Provider value={!moving}>
      <View style={styles.all} key={name}>
        {GALLERY[name]()}
        <View pointerEvents="none" style={styles.tag}><T kind="small" style={styles.words}>Sample data</T></View>
      </View>
    </Still.Provider>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1, backgroundColor: color.paper },
  /** Stands in for the 3D court, which App draws behind the screens. */
  court: { flex: 1, backgroundColor: color.court },
  tag: { position: 'absolute', top: 0, alignSelf: 'center', backgroundColor: hue.gold.fill, paddingHorizontal: space.x8, borderBottomLeftRadius: size.corner / 2, borderBottomRightRadius: size.corner / 2 },
  words: { color: hue.gold.onFill },
});
