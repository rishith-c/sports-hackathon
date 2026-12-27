import { useEffect, useState, type RefObject } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BROAD_GAME } from '../../../web/src/fixtures';
import { GameSpec } from '../../../web/src/contract';
import { listenToAirPods } from '../../modules/airpods-motion';
import { OutputButton } from '../../modules/sound-route';
import { Mascot, PlacePicture, Reward, SetupPicture, SkillPicture } from '../art';
import type { StageHandle } from '../stage/Stage';

/** Not part of the app. Shows that the native parts and the 3D work: open somatic://show/shell. */
export function Shell({ stage, page }: { stage: RefObject<StageHandle | null>; page: string[] }) {
  const top = useSafeAreaInsets().top;
  const [air, setAir] = useState('no packet yet');
  useEffect(() => listenToAirPods((e) => setAir(e.json)), []);
  useEffect(() => {
    stage.current?.send({ k: 'move', name: 'broadjump' });
    stage.current?.send({ k: 'scene', name: 'plan' });
  }, [stage]);

  return (
    <View style={[styles.text, { top: top + 8 }]} pointerEvents="none">
      <Text style={styles.title}>Somatic shell, {__DEV__ ? 'Debug' : 'Release'}</Text>
      {page.map((line) => <Text key={line} style={styles.body}>{line}</Text>)}
      <Text style={styles.body}>AirPods: {air}</Text>
      <Text style={styles.body}>Shared code: {GameSpec.parse(BROAD_GAME).title}</Text>
    </View>
  );
}

/** Not part of the app. Every kind of drawing once: open somatic://show/art. */
export function ArtCheck() {
  const top = useSafeAreaInsets().top;
  return (
    <ScrollView style={styles.art} contentContainerStyle={[styles.artIn, { paddingTop: top + 8 }]}>
      <Mascot pose="jump" size={200} onPress={() => {}} />
      <Mascot pose="think" size={120} />
      <SkillPicture skill="swing" size={136} moving />
      <SkillPicture skill="dip" size={60} />
      <PlacePicture place="pocket" size={170} />
      <SetupPicture kind="friend" size={200} />
      <Reward name="chest" state="done" size={72} />
      <OutputButton style={{ width: 44, height: 44 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  text: { position: 'absolute', left: 20, right: 20, gap: 2 },
  title: { fontFamily: 'SairaSemiCondensed-ExtraBold', fontSize: 28, lineHeight: 34, color: '#13205C' },
  body: { fontFamily: 'Saira-Medium', fontSize: 13, lineHeight: 17, color: '#13205C' },
  art: { ...StyleSheet.absoluteFill, backgroundColor: '#FFFFFF' },
  artIn: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, paddingHorizontal: 20, paddingBottom: 40 },
});
