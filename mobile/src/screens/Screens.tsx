import { useMemo, type ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { isJump } from '../../../web/src/contract';
import { dayOf, todayOn } from '../../../web/src/learn';
import type { ToStage } from '../link';
import { AnswerScreen } from './Answer';
import { BuildingScreen } from './Building';
import { CardsScreen } from './Cards';
import { CoachScreen } from './Coach';
import { CompleteScreen } from './Complete';
import { FilmingScreen } from './Filming';
import { GoalScreen } from './Goal';
import { HeightScreen } from './Height';
import { Feels, Swap, type ScreenFeel } from './parts';
import { PathScreen } from './Path';
import { PlacingScreen } from './Placing';
import type { FlowActions, FlowState, Slot } from './props';
import { RestScreen } from './Rest';
import { SettingsScreen } from './Settings';
import { color } from './theme';
import { NoCameraScreen, OpeningScreen } from './Trouble';
import { againstBefore, bestOf, countWords, lastWeek } from './words';
import { YouScreen } from './You';

export interface ScreensProps {
  state: FlowState;
  actions: FlowActions;
  /** src/feel. Left out, the screens are silent. */
  feel?: ScreenFeel;
  /** Tells the 3D page how much of it is covered. */
  stage?: (m: ToStage) => void;
  /** The live camera picture for getting into place and jumping. Left out, the 3D court shows there. */
  camera?: Slot;
  /** Apple's button for where the sound comes out. */
  output?: Slot;
  /** The goal field was touched: wake the AI up. */
  onWarm?: () => void;
  /** Only for pictures. The app leaves it out and gets today. */
  now?: Date;
  sound?: boolean;
  onSound?: (on: boolean) => void;
}

/** Draws the step the flow is on. The 3D page stays behind it and shows only where a screen leaves it open. */
export function Screens(props: ScreensProps) {
  const { state, feel } = props;
  // The day only matters when a screen opens.
  const now = useMemo(() => props.now ?? new Date(), [state.step]);
  const [id, screen, open] = pick(props, now);
  const swap = <Swap id={id} travel={false} pointerEvents="box-none" style={styles.all}>{screen}</Swap>;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, !open && styles.paper]}>
      {feel ? <Feels.Provider value={feel}>{swap}</Feels.Provider> : swap}
    </View>
  );
}

/** Which screen, its name for the change-over, and whether the 3D page shows behind it. */
function pick({ state, actions, stage, camera, output, onWarm, sound, onSound }: ScreensProps, now: Date): [string, ReactNode, boolean?] {
  const { step, lesson, path, practice, earned } = state;
  if (!state.loaded) return ['opening', <OpeningScreen />];
  const goal: [string, ReactNode] = ['goal', <GoalScreen practice={practice} onClose={state.paths.length ? actions.home : null} onGoal={actions.submit} onWarm={onWarm} />];
  const home: [string, ReactNode] = path?.lessons.length
    ? [`path ${path.id}`, <PathScreen path={path} paths={state.paths} progress={state.progress} now={now} practice={practice} onStart={(l) => actions.openLesson(l.id)} onOpen={actions.openPath} onNew={actions.newGoal} onYou={actions.openYou} />]
    : goal;

  switch (step) {
    case 'goal': return goal;
    case 'path': return home;
    case 'building': return ['building', <BuildingScreen goal={path?.goal ?? ''} path={path} building={state.building} practice={practice} onShow={actions.home} />];
    case 'you': return ['you', <YouScreen progress={state.progress} paths={state.paths} history={state.history} days={state.days} now={now} practice={practice} onClose={actions.home} onSettings={actions.openSettings} />];
    case 'settings': return ['settings', <SettingsScreen heightCm={state.bodyHeightCm} onHeight={actions.setBodyHeight} practice={practice} onPractice={actions.setPractice} sound={sound} onSound={onSound}
      pairing={state.pairing} onPair={actions.pairCoach} onUnpair={actions.unpairCoach} onClose={actions.home} />];
  }
  if (!lesson) return home;

  const all = lesson.spec.sets * lesson.spec.repsPerSet;
  switch (step) {
    case 'cards': return [`cards ${lesson.id}`, <CardsScreen lesson={lesson} answered={state.answered} practice={practice} onAnswer={actions.answerCard} onDone={actions.cardsDone} onClose={actions.home} />];
    case 'place':
      // Asked here, before the camera starts, because a distance needs it.
      if (state.bodyHeightCm === null && !practice && isJump(lesson.spec.exercise)) return ['height', <HeightScreen cm={null} onSet={actions.setBodyHeight} onClose={actions.home} />];
      return ['place', <PlacingScreen lesson={lesson} airpods={state.airpods} trouble={state.trouble.airpods} practice={practice} output={output} onDone={actions.placed} onClose={actions.home} />];
    case 'setup':
    case 'jump':
      if (state.trouble.camera && !practice) return ['camera', <NoCameraScreen why={state.trouble.camera} onSettings={() => { Linking.openSettings().catch(() => {}); }} onPractice={() => actions.setPractice(true)} onClose={actions.home} />];
      return ['film', <FilmingScreen state={state} actions={actions} camera={practice ? undefined : camera} onInset={(i) => stage?.({ k: 'inset', ...i })} />, true];
    case 'answer': return ['answer', <AnswerScreen state={state} actions={actions} onInset={(bottom) => stage?.({ k: 'inset', top: 0, bottom })} />, true];
    case 'coach': return ['coach', <CoachScreen state={state} actions={actions} />];
    case 'rest': return ['rest', <RestScreen left={state.restLeft} cue={state.cue?.text ?? null} done={state.reps.length} all={all} practice={practice} onSkip={actions.skipRest} onClose={actions.finish} />];
    case 'complete': {
      if (!earned) return home;
      const best = bestOf(state.jumps);
      const kept = earned.finished && earned.measured;
      const jumped = isJump(lesson.spec.exercise);
      return ['complete', <CompleteScreen title={lesson.title} earned={earned} today={todayOn(state.progress, now)} jumps={state.jumps} practice={practice}
        days={lastWeek(now, kept ? [...state.days, dayOf(now)] : state.days)}
        best={best && { jump: best, ...againstBefore(best, state.before) }}
        clean={!jumped && state.summary ? { n: state.summary.clean, of: countWords({ ...lesson.spec, sets: 1, repsPerSet: state.summary.reps }) } : null}
        opened={path?.lessons.find((l) => l.id === earned.unlocked)?.title ?? null} onDone={actions.home} onAgain={actions.again} />];
    }
  }
}

const styles = StyleSheet.create({ all: { flex: 1 }, paper: { backgroundColor: color.paper } });
