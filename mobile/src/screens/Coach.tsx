import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Mascot } from './art';
import { Film } from './Film';
import { Button, Card, Chunk, LessonBar, Page, ProgressBar } from './kit';
import { Enter, Icon, Swap, T } from './parts';
import type { FlowActions, FlowState } from './props';
import { color, hue, motion, picture, share, size, space } from './theme';
import { turnWords } from './words';

export interface CoachProps {
  state: Pick<FlowState, 'lesson' | 'jump' | 'coach' | 'reps' | 'practice'>;
  actions: Pick<FlowActions, 'sendFilm' | 'nextJump' | 'touched' | 'home'>;
}

/** Astra's view of the player's own film: one good thing, and the one thing to change. */
export function CoachScreen({ state, actions }: CoachProps) {
  const { height } = useWindowDimensions();
  const [at, setAt] = useState<number | null>(null);
  const { lesson, jump, coach, reps } = state;
  if (!lesson) return null;
  const { note } = coach;
  const all = lesson.spec.sets * lesson.spec.repsPerSet;
  const wait = coach.state === 'sending' || coach.state === 'watching';
  const next = reps.length >= all ? 'See how you did' : 'Next jump';
  return (
    <View style={styles.page} onTouchStart={actions.touched}>
      <Page practice={state.practice} top={<LessonBar value={0.3 + (0.7 * reps.length) / all} label={turnWords(lesson.spec, reps.length - 1)} onClose={actions.home} />}
        bottom={
          <View style={styles.actions}>
            <Button title={wait ? 'Go on, tell me later' : next} plain={wait} tone={wait ? 'court' : 'red'} onPress={actions.nextJump} />
            {coach.state === 'failed' && coach.again && <Button plain tone="court" title="Try again" onPress={actions.sendFilm} />}
          </View>
        }>
        <View style={styles.all}>
          {jump?.video
            ? <View style={{ height: height * share.film }}><Film uri={jump.video} at={at} /></View>
            : <View style={styles.center}><Mascot pose={wait ? 'watch' : note ? 'coach' : 'idle'} size={picture.coach} /></View>}
          {!!note?.clear && note.moments.length > 0 && jump?.video && (
            <View style={styles.moments}>
              {note.moments.slice(0, 3).map((m) => (
                <Chunk key={m.t} height={size.cardEdge} radius={size.corner} fill={at === m.t ? hue.blue.wash : color.paper} edge={at === m.t ? hue.blue.fill : color.line} border={at === m.t ? hue.blue.fill : color.line}
                  selected={at === m.t} label={m.text} hint="Shows this moment in the film" onPress={() => setAt(at === m.t ? null : m.t)} style={styles.grow} face={styles.moment}>
                  <T kind="smallStrong" style={at === m.t && { color: hue.blue.text }}>{m.text}</T>
                </Chunk>
              ))}
            </View>
          )}
          <Swap id={note ? 'note' : coach.state}>
            {note ? (note.clear ? (
              <View style={styles.list}>
                <Enter><Card tone="green"><Line name="checkmark" tone="green" title={note.good} /></Card></Enter>
                <Enter after={motion.stagger * 2}><Card tone="red"><Line name="arrow.up" tone="red" title={note.fix} more={note.why} /></Card></Enter>
                <Enter after={motion.stagger * 4}><Card tone="blue"><T kind="lead" style={{ color: hue.blue.text }}>{`Next jump: ${note.cue}`}</T></Card></Enter>
                <T kind="small" tone="soft">Words by Astra, an AI run by OpenAI. Every number in this app is measured on your phone.</T>
              </View>
            ) : (
              <Card tone="blue"><Line name="video.fill" tone="blue" title={note.fix} more={note.why} /></Card>
            )) : wait ? (
              <View style={styles.list}>
                <T kind="heading" accessibilityLiveRegion="polite">{coach.state === 'sending' ? 'Sending your film' : 'Astra is watching'}</T>
                {coach.state === 'sending' ? <ProgressBar value={coach.part} tone="blue" label="Sending" /> : <T tone="soft">It looks at your film from start to end. You can jump on and read it later.</T>}
              </View>
            ) : (
              <View style={styles.list}>
                <T kind="heading">No word from Astra</T>
                <T tone="soft">{coach.why ?? 'It could not watch this one.'}</T>
                <T tone="soft">Your numbers are safe: they were measured here.</T>
              </View>
            )}
          </Swap>
        </View>
      </Page>
    </View>
  );
}

function Line({ name, tone, title, more }: { name: 'checkmark' | 'arrow.up' | 'video.fill'; tone: 'green' | 'red' | 'blue'; title: string; more?: string }) {
  return (
    <View style={styles.line}>
      <View style={[styles.badge, { backgroundColor: hue[tone].fill }]}><Icon name={name} tint={hue[tone].onFill} at={size.iconSmall} weight="heavy" /></View>
      <View style={styles.grow}>
        <T kind="lead" style={{ color: hue[tone].text }}>{title}</T>
        {!!more && <T kind="small" style={{ color: hue[tone].text }}>{more}</T>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  grow: { flex: 1 },
  center: { alignItems: 'center' },
  all: { gap: space.x16 },
  actions: { gap: space.x12 },
  list: { gap: space.x12 },
  moments: { flexDirection: 'row', gap: space.x8, alignItems: 'stretch' },
  moment: { minHeight: size.touch, padding: space.x8, justifyContent: 'center' },
  line: { flexDirection: 'row', gap: space.x12 },
  badge: { width: size.badge, height: size.badge, borderRadius: size.round, alignItems: 'center', justifyContent: 'center' },
});
