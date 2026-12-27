import { StyleSheet, View } from 'react-native';
import { Actor } from './Actor';
import { c } from './colors';
import { SPOTS, type Spot } from './skills';

/** Where an AirPod goes, close up: it slips into its place, again and again. */
export function PlacePicture({ place, size, moves = true }: { place: Spot; size: number; moves?: boolean }) {
  const { pose, box } = SPOTS[place];
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.18 }]}>
      <Actor pose={pose} size={size} box={box} moves={moves} cut />
    </View>
  );
}

const styles = StyleSheet.create({ tile: { overflow: 'hidden', backgroundColor: c.tile } });
