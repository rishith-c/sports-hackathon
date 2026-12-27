import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { PlacePicture } from './art';
import { Button, Card, LessonBar, Page } from './kit';
import { Icon, T } from './parts';
import type { FlowState, PathLesson, Slot } from './props';
import { color, hue, picture, size, space } from './theme';
import { placeWords } from './words';

export interface PlacingProps {
  lesson: PathLesson; airpods: FlowState['airpods']; trouble: string | null; practice: boolean;
  /** Apple's button for choosing where sound comes out. Only needed when no AirPod stays in an ear. */
  output?: Slot;
  onDone(): void; onClose(): void;
}

/** Where to keep the AirPods for this lesson, and whether they are really sending. */
export function PlacingScreen({ lesson, airpods, trouble, practice, output, onDone, onClose }: PlacingProps) {
  const words = placeWords[lesson.place];
  const on = airpods === 'on';
  const must = lesson.needs === 'airpods';
  return (
    <Page practice={practice} top={<LessonBar value={0.3} label="Lesson progress" onClose={onClose} right={output} />}
      bottom={<Button title={on ? 'They’re in' : must ? 'Try without them' : 'Go on without AirPods'} plain={!on} tone={on ? 'red' : 'court'} onPress={onDone} />}>
      <View style={styles.all}>
        <T kind="title" accessibilityRole="header">{words.title}</T>
        <View style={styles.center}><PlacePicture place={lesson.place} size={picture.place} /></View>
        <T>{lesson.placeWhy}</T>
        <Card tone={on ? 'green' : 'court'} face={styles.row}>
          {on ? <Icon name="checkmark.circle.fill" tint={hue.green.fill} at={size.badge} /> : trouble ? <Icon name="airpods" tint={color.soft} at={size.badge} /> : <ActivityIndicator color={color.soft} style={styles.wait} />}
          <View style={styles.grow}>
            <T kind="strong" accessibilityLiveRegion="polite" style={on && { color: hue.green.text }}>{on ? 'Your AirPods are working' : trouble ? 'No AirPods right now' : 'Looking for your AirPods'}</T>
            {!on && <T kind="small" tone="soft">{trouble ?? 'Take them out of the case and put one in your ear.'}</T>}
            {!on && <T kind="small" tone="soft">{must ? 'This lesson is measured with AirPods, so it gives no stars without them.' : 'The camera measures the jump. AirPods add how hard you push and land.'}</T>}
          </View>
        </Card>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  all: { gap: space.x16 },
  center: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  wait: { width: size.badge, height: size.badge },
});
