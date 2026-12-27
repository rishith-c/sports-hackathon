import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { color, size } from './theme';

/** The player's own film, over and over, slowed down. `at` jumps to one moment and holds it there. */
export function Film({ uri, at }: { uri: string; at: number | null }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.playbackRate = 0.5; p.play(); });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (at === null) player.play();
    else { player.pause(); player.currentTime = at / 1000; }
  }, [at, player]);
  return (
    <View accessible accessibilityLabel="Your film" style={styles.box}>
      <VideoView player={player} nativeControls={false} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]} onFirstFrameRender={() => setReady(true)} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { flex: 1, backgroundColor: color.courtDeep, borderRadius: size.corner, overflow: 'hidden' } });
