import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BROAD_GAME } from '../web/src/fixtures';
import { GameSpec } from '../web/src/contract';
import { listenToAirPods } from './modules/airpods-motion';
import { Stage, type StageHandle } from './src/stage/Stage';

export default function App() {
  const stage = useRef<StageHandle>(null);
  const [air, setAir] = useState('no packet yet');
  const [page, setPage] = useState('loading');

  useEffect(() => listenToAirPods((e) => setAir(e.json)), []);
  useEffect(() => {
    stage.current?.send({ k: 'scene', name: 'home' });
    stage.current?.send({ k: 'move', name: 'broadjump' });
    const id = setInterval(() => stage.current?.send({ k: 'form', v: Math.random() }), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={styles.root}>
        <Stage ref={stage} onMessage={(m) => setPage(JSON.stringify(m))} />
        <View style={styles.text} pointerEvents="none">
          <Text style={styles.title}>Somatic shell</Text>
          <Text style={styles.body}>Page: {page}</Text>
          <Text style={styles.body}>AirPods: {air}</Text>
          <Text style={styles.body}>Shared code: {GameSpec.parse(BROAD_GAME).title}</Text>
          <Text style={styles.body}>{__DEV__ ? 'Debug' : 'Release'}</Text>
        </View>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  text: { position: 'absolute', top: 72, left: 24, right: 24, gap: 4 },
  title: { fontFamily: 'SairaSemiCondensed-ExtraBold', fontSize: 34, lineHeight: 40, color: '#13205C' },
  body: { fontFamily: 'Saira-Medium', fontSize: 15, lineHeight: 20, color: '#13205C' },
});
