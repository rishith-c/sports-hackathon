import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BodyCameraView } from './modules/body-pose';
import { OutputButton } from './modules/sound-route';
import { warmUp } from './src/ai';
import { ArtCheck, Shell } from './src/check/Shell';
import { feel } from './src/feel';
import { useFlow } from './src/flow/useFlow';
import type { FromStage, ToStage } from './src/link';
import { Gallery, Screens, type GalleryName } from './src/screens';
import { Stage, type StageHandle } from './src/stage/Stage';

/** For checking: somatic://show/<name> opens one screen with sample data, `shell` and `art` show the parts, `app` goes back. */
function useShown() {
  const [show, setShow] = useState('app');
  useEffect(() => {
    const open = (url?: string | null) => { const name = url?.match(/show\/([\w-]+)/)?.[1]; if (name) setShow(name); };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    return () => sub.remove();
  }, []);
  return show;
}

export default function App() {
  const stage = useRef<StageHandle>(null);
  const send = useCallback((m: ToStage) => stage.current?.send(m), []);
  const { state, actions } = useFlow({ stage: send });
  const show = useShown();
  const [page, setPage] = useState<Record<string, string>>({});
  const heard = useCallback((m: FromStage) => {
    actions.fromStage(m);
    if (m.k !== 'fps' || show === 'shell') setPage((p) => ({ ...p, [m.k]: JSON.stringify(m) }));
  }, [actions, show]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={styles.root}>
        <Stage ref={stage} onMessage={heard} />
        {show === 'app' ? (
          <Screens
            state={state} actions={actions} feel={feel} stage={send} onWarm={() => { void warmUp(); }}
            camera={<BodyCameraView style={StyleSheet.absoluteFill} />}
            output={<OutputButton tint="#5A68A8" style={{ width: 44, height: 44 }} />}
          />
        ) : show === 'shell' ? <Shell stage={stage} page={Object.values(page)} />
          : show === 'art' ? <ArtCheck />
          : <Gallery key={show} name={show as GalleryName} />}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#FFFFFF' } });
