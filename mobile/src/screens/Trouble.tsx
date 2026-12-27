import { Linking, StyleSheet, View } from 'react-native';
import { Mascot } from './art';
import { Button, LessonBar, Page } from './kit';
import { T } from './parts';
import { size, space } from './theme';

/** The camera cannot run. Says why, and what still works. */
export function NoCameraScreen({ why, onPractice, onClose }: { why: string; onPractice(): void; onClose(): void }) {
  return (
    <Page middle="center" top={<LessonBar value={0.3} label="Lesson progress" onClose={onClose} />}
      bottom={<View style={styles.actions}><Button title="Open Settings" onPress={() => { Linking.openSettings().catch(() => {}); }} /><Button plain tone="court" title="Look around with made-up data" onPress={onPractice} /></View>}>
      <View style={styles.all}>
        <Mascot pose="film" size={200} />
        <T kind="title" accessibilityRole="header" style={styles.center}>I can’t see you yet</T>
        <T tone="soft" style={styles.center}>{why}</T>
        <T tone="soft" style={styles.center}>The film is measured here and stays on your phone.</T>
      </View>
    </Page>
  );
}

/** For the moment at launch while saved goals are read. */
export function OpeningScreen() {
  return <Page middle="center"><View style={styles.all}><Mascot pose="idle" size={size.stepNow * 2} /></View></Page>;
}

const styles = StyleSheet.create({
  actions: { gap: space.x12 },
  all: { alignItems: 'center', gap: space.x12 },
  center: { textAlign: 'center' },
});
