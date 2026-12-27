import { StyleSheet, View } from 'react-native';
import { Mascot } from './art';
import { Button, Card, LessonBar, Page } from './kit';
import { Numeral } from './Numeral';
import { T } from './parts';
import { space } from './theme';
import { plural } from './words';

export interface RestProps { left: number | null; cue: string | null; done: number; all: number; practice: boolean; onSkip(): void; onClose(): void }

/** Between two rounds. */
export function RestScreen({ left, cue, done, all, practice, onSkip, onClose }: RestProps) {
  return (
    <Page practice={practice} middle="center" top={<LessonBar value={0.3 + (0.7 * done) / all} label={`${done} of ${all} done`} onClose={onClose} />} bottom={<Button title="I’m ready" onPress={onSkip} />}>
      <View style={styles.all}>
        <Mascot pose="tired" size={190} />
        <T kind="title" accessibilityRole="header">Shake your legs out</T>
        {left !== null && <View style={{ width: String(left).length > 1 ? 250 : 130 }}><Numeral at="far" value={left} spoken={`${plural(left, 'second')} left`} steady /></View>}
        {cue && <Card tone="blue" style={styles.cue}><T kind="lead">{`Next: ${cue[0]!.toLowerCase()}${cue.slice(1)}`}</T></Card>}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({ all: { alignItems: 'center', gap: space.x24 }, cue: { alignSelf: 'stretch' } });
