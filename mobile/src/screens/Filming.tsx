import { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isJump } from '../../../web/src/contract';
import { SetupPicture } from './art';
import { Button, LessonBar, MadeUp } from './kit';
import { Numeral } from './Numeral';
import { Pop, Swap, T } from './parts';
import type { FlowActions, FlowState, Slot } from './props';
import { color, hue, motion, size, space } from './theme';
import { turnWords } from './words';

export interface FilmingProps {
  state: Pick<FlowState, 'step' | 'lesson' | 'practice' | 'game' | 'cue' | 'hold' | 'todo' | 'count' | 'measuring' | 'problem' | 'paused' | 'camera' | 'reps'>;
  actions: Pick<FlowActions, 'startNow' | 'finish' | 'home'>;
  /** The live camera, for a friend who holds the phone. Leave it out and the 3D court shows through. */
  camera?: Slot;
  onInset?: (i: { top: number; bottom: number; left: number }) => void;
}

interface Line { id: string; far: string; near: string; ok?: boolean; number?: number }

function lineOf({ step, lesson, game, cue, todo, hold, measuring, problem, paused, camera }: FilmingProps['state']): Line {
  const jump = lesson ? isJump(lesson.spec.exercise) : true;
  if (step === 'setup') {
    if (camera !== 'on' && !todo) return { id: 'wait', far: 'One moment', near: 'The camera is starting.' };
    switch (todo) {
      case 'step-in': return { id: 'in', far: 'Step in', near: 'Stand side on, about three big steps from the phone.' };
      case 'show-feet': return { id: 'feet', far: 'Show your feet', near: 'Your whole body has to be in the picture, floor included.' };
      case 'stand-still': return { id: 'still', far: 'Stand still', near: 'Two seconds, then we go.' };
      case 'get-into-position': return { id: 'position', far: 'Get ready', near: lesson?.spec.exercise === 'pushup' ? 'Arms straight, body in one line, side on.' : 'Stand tall, side on to the phone.' };
      case null: return { id: 'hold', far: hold > 0 ? 'Hold it' : 'Looking good', near: 'Stay there and wait for “go”.', ok: true };
    }
  }
  if (paused === 'lost') return { id: 'lost', far: 'Come back', near: 'You left the picture. It goes on as soon as you are back.' };
  if (paused === 'away') return { id: 'away', far: 'Paused', near: 'Nothing is counted while you are away.' };
  if (measuring) return { id: 'got', far: 'Got it!', near: 'Measuring your jump.', ok: true };
  if (problem) return { id: 'again', far: 'Once more', near: problem };
  if (jump) return { id: 'jump', far: 'Jump!', near: cue?.text ?? lesson?.teaches ?? '', ok: true };
  return { id: 'reps', far: '', near: cue?.text ?? lesson?.teaches ?? '', number: game?.rep ?? 0 };
}

/** Getting into place, and then the jump itself. Big words for the player three metres away, small ones for whoever holds the phone. */
export function FilmingScreen({ state, actions, camera, onInset }: FilmingProps) {
  const safe = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  const { lesson, reps, count, hold, step } = state;
  const line = lineOf(state);
  const [top, setTop] = useState(0);
  const [bottom, setBottom] = useState(0);
  useEffect(() => { onInset?.(wide ? { top: 0, bottom: 0, left: bottom } : { top, bottom, left: 0 }); }, [top, bottom, wide]);

  const ok = useSharedValue(line.ok ? 1 : 0);
  useEffect(() => { ok.value = withTiming(line.ok ? 1 : 0, motion.press); }, [line.ok]);
  const green = useAnimatedStyle(() => ({ opacity: ok.value }));

  if (!lesson) return null;
  const all = lesson.spec.sets * lesson.spec.repsPerSet;
  const setup = step === 'setup';
  const leave = !setup && reps.length ? actions.finish : actions.home;
  const bar = (
    <>
      <LessonBar value={0.3 + (0.7 * reps.length) / all} label={turnWords(lesson.spec, reps.length)} onClose={leave} />
      {state.practice && <MadeUp />}
    </>
  );
  const edges = { paddingLeft: Math.max(safe.left, size.margin), paddingRight: wide ? size.margin : Math.max(safe.right, size.margin) };
  return (
    <View style={styles.page} pointerEvents="box-none">
      {camera && <View style={[StyleSheet.absoluteFill, styles.camera]}>{camera}</View>}

      {!wide && <View onLayout={(e) => setTop(e.nativeEvent.layout.height)} style={[styles.top, edges, { paddingTop: safe.top + space.x8 }]}>{bar}</View>}

      <View pointerEvents="none" style={[styles.middle, wide && { marginLeft: width * 0.44 }]}>
        {count !== null && (
          <Pop key={count} drop>
            <View style={styles.count}><Numeral at="far" value={count} spoken={String(count)} ink={color.onCourt} /></View>
          </Pop>
        )}
      </View>

      <View onLayout={(e) => setBottom(wide ? e.nativeEvent.layout.width : e.nativeEvent.layout.height)}
        style={[wide ? [styles.side, { width: width * 0.44, paddingTop: Math.max(safe.top, space.x16) }] : styles.bottom, edges, { paddingBottom: Math.max(safe.bottom, space.x16) + space.x4 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, wide ? styles.sideShape : styles.bottomShape, { backgroundColor: hue.green.wash }, green]} />
        {wide && <View>{bar}</View>}
        <Swap id={line.id} style={wide && styles.grow}>
          <View accessible accessibilityLiveRegion="assertive" accessibilityLabel={`${line.far}. ${line.near}`} style={styles.words}>
            <T kind="lead" tone="soft">{setup ? lesson.title : turnWords(lesson.spec, reps.length)}</T>
            {line.number !== undefined
              ? <Numeral at="far" value={line.number} unit={`/ ${lesson.spec.repsPerSet}`} spoken={`${line.number} of ${lesson.spec.repsPerSet}`} />
              : <T kind="far" adjustsFontSizeToFit numberOfLines={2} style={line.ok && { color: hue.green.text }}>{line.far}</T>}
            <T kind="lead" style={line.ok && { color: hue.green.text }}>{line.near}</T>
          </View>
        </Swap>
        {setup && state.todo === 'step-in' && !wide && (
          <View style={styles.ways}>
            <Way kind="lean" words="Lean the phone on something" />
            <Way kind="friend" words="Or a friend holds it" />
          </View>
        )}
        {setup && (
          <View style={styles.hold}>
            <Hold part={hold} />
            <Button plain tone="court" title="Start without waiting" onPress={actions.startNow} />
          </View>
        )}
      </View>
    </View>
  );
}

function Way({ kind, words }: { kind: 'lean' | 'friend'; words: string }) {
  return <View style={styles.way}><SetupPicture kind={kind} size={72} /><T kind="smallStrong" style={styles.grow}>{words}</T></View>;
}

/** Fills over the two seconds of standing still. Follows the real value, so stepping away empties it. */
function Hold({ part }: { part: number }) {
  const v = useSharedValue(part);
  useEffect(() => { v.value = withTiming(part, motion.press); }, [part]);
  const moved = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0.001, v.value) }] }));
  return <View accessibilityElementsHidden style={styles.holdTrack}><Animated.View style={[styles.holdFill, moved]} /></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  grow: { flex: 1 },
  camera: { backgroundColor: color.court },
  top: { backgroundColor: color.paper, paddingBottom: space.x12, gap: space.x8, borderBottomLeftRadius: space.x24, borderBottomRightRadius: space.x24 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  count: { width: 260, height: 260, borderRadius: size.round, backgroundColor: hue.red.fill, borderBottomWidth: space.x12, borderColor: hue.red.edge, alignItems: 'center', justifyContent: 'center' },
  bottom: { backgroundColor: color.paper, paddingTop: space.x16, gap: space.x16, borderTopLeftRadius: space.x24, borderTopRightRadius: space.x24 },
  bottomShape: { borderTopLeftRadius: space.x24, borderTopRightRadius: space.x24 },
  side: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: color.paper, gap: space.x16, borderTopRightRadius: space.x24, borderBottomRightRadius: space.x24 },
  sideShape: { borderTopRightRadius: space.x24, borderBottomRightRadius: space.x24 },
  words: { gap: space.x8 },
  ways: { flexDirection: 'row', gap: space.x12 },
  way: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.x8 },
  hold: { gap: space.x12 },
  holdTrack: { height: space.x8, borderRadius: size.round, backgroundColor: color.locked, overflow: 'hidden' },
  holdFill: { height: space.x8, borderRadius: size.round, backgroundColor: hue.green.fill, transformOrigin: 'left' },
});
