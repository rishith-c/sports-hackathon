import { useEffect, useState, type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BROAD_GAME } from '../../../web/src/fixtures';
import { GameSpec } from '../../../web/src/contract';
import { listenToAirPods } from '../../modules/airpods-motion';
import { OutputButton } from '../../modules/sound-route';
import { Mascot } from '../art';
import type { StageHandle } from '../stage/Stage';

/** Not part of the app. Shows that the native parts work: open somatic://show/shell. */
export function Shell({ stage, page }: { stage: RefObject<StageHandle | null>; page: string }) {
  const [air, setAir] = useState('no packet yet');
  useEffect(() => listenToAirPods((e) => setAir(e.json)), []);
  useEffect(() => {
    stage.current?.send({ k: 'scene', name: 'play' });
    stage.current?.send({ k: 'move', name: 'broadjump' });
    const id = setInterval(() => stage.current?.send({ k: 'form', v: Math.random() }), 1000);
    return () => clearInterval(id);
  }, [stage]);

  return (
    <>
      <View style={styles.text} pointerEvents="none">
        <Text style={styles.title}>Somatic shell</Text>
        <Text style={styles.body}>Page: {page}</Text>
        <Text style={styles.body}>AirPods: {air}</Text>
        <Text style={styles.body}>Shared code: {GameSpec.parse(BROAD_GAME).title}</Text>
        <Text style={styles.body}>{__DEV__ ? 'Debug' : 'Release'}</Text>
      </View>
      <View style={styles.mascots}>
        <Mascot pose="jump" size={200} onPress={() => {}} />
        <Mascot pose="think" size={100} />
        <OutputButton style={{ width: 44, height: 44 }} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  text: { position: 'absolute', top: 72, left: 20, right: 20, gap: 4 },
  mascots: { position: 'absolute', bottom: 24, left: 20, right: 20, flexDirection: 'row', alignItems: 'flex-end' },
  title: { fontFamily: 'SairaSemiCondensed-ExtraBold', fontSize: 34, lineHeight: 40, color: '#13205C' },
  body: { fontFamily: 'Saira-Medium', fontSize: 15, lineHeight: 20, color: '#13205C' },
});
