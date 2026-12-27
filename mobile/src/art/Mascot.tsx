import { Pressable } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { Actor } from './Actor';
import type { PoseName } from './rig';
import { SIZE } from './scene';

export type MascotPose = Extract<PoseName, 'idle' | 'jump' | 'cheer' | 'sad' | 'tired' | 'think' | 'watch' | 'point' | 'sleep' | 'coach' | 'airpods' | 'film'>;

export interface MascotProps {
  pose: MascotPose;
  /** Width in points. The box is 202/220 as tall. A jump rises above it, so do not clip the parent. */
  size: number;
  /** Mirrored, to point or look the other way. */
  flip?: boolean;
  /** False holds the pose still, for lists and small sizes. Reduce Motion does the same. */
  moves?: boolean;
  /** With this it takes taps, and springs at each one. */
  onPress?: () => void;
}

const BOX = { x: 0, y: 0, ...SIZE };

/** The green ball with the red headband: Suhas's character, alive. Changing `pose` moves it there. */
export function Mascot({ pose, size, flip, moves, onPress }: MascotProps) {
  const taps = useSharedValue(0);
  const actor = <Actor pose={pose} size={size} box={BOX} flip={flip} moves={moves} taps={taps} />;
  if (!onPress) return actor;
  return (
    <Pressable accessible={false} onPressIn={() => { taps.value += 1; }} onPress={onPress}>{actor}</Pressable>
  );
}
