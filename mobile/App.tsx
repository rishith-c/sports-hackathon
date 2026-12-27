import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PUSHUP_GAME } from '../web/src/fixtures';
import { GameSpec } from '../web/src/contract';
import { listenToAirPods } from './modules/airpods-motion';
import { Stage, type StageHandle } from './src/stage/Stage';

export default function App() {
  const stage = useRef<StageHandle>(null);
  const [air, setAir] = useState('no packet yet');
  const [page, setPage] = useState('loading');

  useEffect(() => listenToAirPods((e) => setAir(e.json)), []);
  useEffect(() => {
    stage.current?.send({ k: 'scene', name: 'body' });
    stage.current?.send({ k: 'move', name: 'pushup' });
    const id = setInterval(() => stage.current?.send({ k: 'form', v: Math.random() }), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={styles.root}>
        <Stage ref={stage} onMessage={(m) => setPage(JSON.stringify(m))} />
        <Text style={styles.text}>
          Somatic shell{'\n'}Page: {page}{'\n'}AirPods: {air}{'\n'}Shared code: {GameSpec.parse(PUSHUP_GAME).title}
        </Text>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F6F4' },
  text: { position: 'absolute', top: 90, left: 24, right: 24, fontSize: 17, color: '#14171C' },
});
