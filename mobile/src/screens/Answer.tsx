import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FlowActions, FlowState } from '../flow/types';
import { Button, LessonBar, MadeUp, ResultSheet, RoundIcon, type SheetTone } from './kit';
import { Numeral } from './Numeral';
import { Icon, Pop, Swap, T } from './parts';
import { color, hue, size, space } from './theme';
import { answerWords, changeFrom, findings, markOf, turnWords } from './words';

export interface AnswerProps {
  state: Pick<FlowState, 'lesson' | 'jump' | 'jumps' | 'reps' | 'verdict' | 'check' | 'moment' | 'coach' | 'newBest' | 'practice'>;
  actions: Pick<FlowActions, 'replay' | 'sendFilm' | 'nextJump' | 'touched' | 'home'>;
  /** On the frame the number touches down. */
  onLand?: (good: boolean) => void;
  /** Points of the screen the sheet covers, so the athlete is framed above it. */
  onInset?: (bottom: number) => void;
}

/** After each jump. The athlete does it again on the court behind, and the answer slides up over it. */
export function AnswerScreen({ state, actions, onLand, onInset }: AnswerProps) {
  const safe = useSafeAreaInsets();
  const { jump, lesson, moment, coach, verdict } = state;
  const [asked, setAsked] = useState(false);
  const spec = lesson?.spec;
  const seen = verdict ? findings(verdict) : [];
  const words = answerWords(verdict);
  const mark = jump ? markOf(jump) : null;
  const tone: SheetTone = words.tone;
  // The number lands at the top of the jump, the answer comes once the feet are down.
  const up = moment === 'top' || moment === 'land' || moment === 'end';
  const down = moment === 'land' || moment === 'end';
  const [shown, setShown] = useState(down);
  useEffect(() => { if (down) setShown(true); }, [down]);
  useEffect(() => { setShown(down); setAsked(false); }, [jump?.rep.n]);
  if (!spec || !jump) return null;

  const total = spec.sets * spec.repsPerSet;
  const change = changeFrom(state.jumps, jump);
  const best = state.newBest && !state.practice;
  const next = state.reps.length >= total ? 'See how you did' : 'Next jump';
  return (
    <View style={styles.page} pointerEvents="box-none" onTouchStart={actions.touched}>
      <View style={[styles.top, { paddingTop: safe.top + space.x8, paddingLeft: Math.max(safe.left, size.margin), paddingRight: Math.max(safe.right, size.margin) }]} pointerEvents="box-none">
        <LessonBar on="court" value={state.reps.length / total} tone="gold" label={turnWords(spec, state.reps.length - 1)} onClose={actions.home}
          right={<RoundIcon on="court" name="arrow.counterclockwise" label="See this jump again" onPress={() => { actions.touched(); actions.replay(); }} />} />
        {state.practice && <MadeUp on="court" />}
        {up && mark && (
          <View style={styles.mark}>
            <Numeral key={jump.rep.n} value={mark.value} unit={mark.unit} spoken={mark.spoken} ink={color.onCourt} best={best} lands onLand={() => onLand?.(tone !== 'red')} />
            <T kind="strong" tone="onCourtSoft">{mark.sure}</T>
            {best ? <Pop after={400} style={styles.pill}><T kind="lead" style={styles.pillWords}>Your best ever</T></Pop> : change && <T kind="strong" tone="onCourt">{change}</T>}
          </View>
        )}
      </View>

      <ResultSheet open={shown || down} tone={tone} title={words.title} onHeight={onInset}
        action={coach.state === 'ask' && asked ? 'Send to Astra' : next}
        onAction={() => (coach.state === 'ask' && asked ? actions.sendFilm() : actions.nextJump())}
        more={asked ? { title: 'Not now', onPress: () => setAsked(false) } : undefined}>
        <Swap id={asked ? 'ask' : 'answer'}>
          {asked ? (
            <T style={{ color: hue[tone].text }}>This sends the film of this jump, your goal and its numbers to Astra, an AI run by OpenAI, through your Mac. Nothing else leaves your phone.</T>
          ) : (
            <View style={styles.answer}>
              <T style={{ color: hue[tone].text }}>{words.reason}</T>
              {seen.length > 1 && (
                <View style={styles.list}>
                  {seen.map((f) => (
                    <View key={f.metric} accessible accessibilityLabel={`${f.said}. ${f.spoken}. ${f.goal}`} style={styles.line}>
                      <Icon name={f.met ? 'checkmark.circle.fill' : 'arrow.up.circle.fill'} tint={f.met ? hue.green.fill : hue.red.fill} at={size.icon} />
                      <T kind="strong" style={styles.grow}>{f.said}</T>
                      <T kind="strong">{f.value}</T>
                    </View>
                  ))}
                </View>
              )}
              {state.check && !state.check.agree && (
                <T kind="small" style={{ color: hue[tone].text }}>{`The camera counted ${(state.check.cameraMs / 1000).toFixed(2)} s in the air and the AirPod ${(state.check.airpodMs / 1000).toFixed(2)} s. They disagree, so take this number with care.`}</T>
              )}
              {coach.state === 'ask' && <Button plain tone={tone} icon="play.rectangle.fill" title="Let Astra watch it" onPress={() => { actions.touched(); setAsked(true); }} />}
              {(coach.state === 'sending' || coach.state === 'watching') && (
                <View style={styles.line}><ActivityIndicator color={hue[tone].text} /><T kind="strong" style={{ color: hue[tone].text }}>{coach.state === 'sending' ? 'Sending your film' : 'Astra is watching'}</T></View>
              )}
            </View>
          )}
        </Swap>
      </ResultSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  grow: { flex: 1 },
  top: { gap: space.x8 },
  mark: { marginTop: space.x16, gap: space.x8, alignItems: 'flex-start' },
  pill: { backgroundColor: hue.gold.fill, borderRadius: size.round, paddingHorizontal: space.x16, paddingVertical: space.x4 },
  pillWords: { color: hue.gold.onFill },
  answer: { gap: space.x12 },
  list: { gap: space.x8, backgroundColor: color.paper, borderRadius: size.corner, padding: space.x12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.x8 },
});
