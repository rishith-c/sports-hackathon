import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Shell } from './src/check/Shell';
import { Gallery } from './src/screens';
import { Stage, type StageHandle } from './src/stage/Stage';

/** somatic://show/<name> opens one screen with sample data, for checking. `shell` shows the native parts. */
const shown = (url?: string | null) => url?.match(/show\/([\w-]+)/)?.[1] ?? null;

export default function App() {
  const stage = useRef<StageHandle>(null);
  const [page, setPage] = useState('loading');
  const [show, setShow] = useState<string>('shell');

  useEffect(() => {
    const open = (url?: string | null) => { const name = shown(url); if (name) setShow(name); };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={styles.root}>
        <Stage ref={stage} onMessage={(m) => setPage(JSON.stringify(m))} />
        {show === 'shell' ? <Shell stage={stage} page={page} /> : <Gallery key={show} name={show as ComponentProps<typeof Gallery>['name']} />}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#FFFFFF' } });
