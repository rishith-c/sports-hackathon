import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Mascot, pictureOf, SkillPicture } from './art';
import { AnswerCard, Button, LessonBar, Page, ResultSheet } from './kit';
import { Enter, Swap, T, useFeel } from './parts';
import type { PathLesson } from './props';
import { hue, motion, picture, size, space } from './theme';

export interface CardsProps {
  lesson: PathLesson; answered: number | null; practice: boolean;
  onAnswer(i: number): void; onDone(): void; onClose(): void;
}

/** One quick question, then how to do it. A wrong answer costs nothing. */
export function CardsScreen({ lesson, answered, practice, onAnswer, onDone, onClose }: CardsProps) {
  const feel = useFeel();
  const { card } = lesson;
  const [picked, setPicked] = useState<number | null>(answered);
  const [how, setHow] = useState(!card);
  const right = card !== null && answered === card.right;
  const pictures = !!card && card.answers.length === 2 && card.answers.every((a) => pictureOf(a.skill));
  const check = () => {
    if (picked === null || !card) return;
    onAnswer(picked);
    if (picked === card.right) feel.right(); else feel.wrong();
  };
  const shown = pictureOf(lesson.skill);
  return (
    <View style={styles.page}>
      <Page practice={practice} top={<LessonBar value={how ? 0.2 : 0.08} label="Lesson progress" onClose={onClose} />}
        bottom={how ? <Button title="Got it" onPress={onDone} /> : <Button title="Check" disabled={picked === null || answered !== null} onPress={check} />}>
        <Swap id={how ? 'how' : 'ask'} style={styles.grow}>
          {how || !card ? (
            <View style={styles.all}>
              <T kind="title" accessibilityRole="header">{lesson.title}</T>
              <View style={styles.center}>{shown ? <SkillPicture skill={shown} size={picture.how} moving /> : <Mascot pose="coach" size={picture.how} />}</View>
              <View style={styles.steps}>
                {lesson.how.map((line, i) => (
                  <Enter key={line} after={motion.stagger * (i + 2)} style={styles.step}>
                    <View style={styles.disc}><T kind="lead" style={styles.number}>{i + 1}</T></View>
                    <T kind="lead" style={styles.grow}>{line}</T>
                  </Enter>
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.all}>
              <T kind="title" accessibilityRole="header">{card.ask}</T>
              {!pictures && <View style={styles.center}><Mascot pose={answered === null ? 'think' : right ? 'cheer' : 'coach'} size={picture.ask} /></View>}
              <View accessibilityRole="radiogroup" style={pictures ? styles.pair : styles.steps}>
                {card.answers.map((a, i) => {
                  const p = pictureOf(a.skill);
                  const checked = answered === null ? undefined : i === card.right ? 'green' : i === answered ? 'red' : undefined;
                  return <AnswerCard key={a.text} title={a.text} tall={pictures} picked={picked === i} checked={checked} style={pictures && styles.grow}
                    picture={pictures && p ? <SkillPicture skill={p} size={picture.answer} moving /> : undefined} onPress={() => { if (answered === null) setPicked(i); }} />;
                })}
              </View>
            </View>
          )}
        </Swap>
      </Page>
      <ResultSheet open={!how && answered !== null} tone={right ? 'green' : 'red'} title={right ? 'That’s right!' : 'Good guess'} action="Continue" onAction={() => setHow(true)}>
        {card && <T style={{ color: hue[right ? 'green' : 'red'].text }}>{right ? card.because : `It’s “${card.answers[card.right]!.text}”. ${card.because}`}</T>}
      </ResultSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  grow: { flex: 1 },
  center: { alignItems: 'center' },
  all: { gap: space.x24 },
  pair: { flexDirection: 'row', gap: space.x12, alignItems: 'stretch' },
  steps: { gap: space.x12 },
  step: { flexDirection: 'row', gap: space.x12, alignItems: 'flex-start' },
  disc: { width: size.badge, height: size.badge, borderRadius: size.round, backgroundColor: hue.blue.wash, alignItems: 'center', justifyContent: 'center' },
  number: { color: hue.blue.text },
});
