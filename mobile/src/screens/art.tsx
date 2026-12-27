import type { ComponentType } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { Place } from '../../../web/src/contract';
import { color } from './theme';

/** The only door to the pictures in ../art, so a screen never cares which ones have landed. */

export type Skill = 'swing' | 'swing-small' | 'dip' | 'dip-small' | 'straight' | 'bent' | 'soft' | 'stiff' | 'forward' | 'up';

export { Mascot } from '../art';

/** Stand-ins until ../art has the real ones. */
/** The picture for a skill id of src/ai/skills.ts. */
const PICTURES: Record<string, Skill> = {
  arms: 'swing', 'arms-small': 'swing-small', dip: 'dip', quickDip: 'dip-small', legs: 'straight', landing: 'soft', angle: 'forward', jumpUp: 'up',
  squatDeep: 'dip', squatSlow: 'dip', squatSmooth: 'up', squatFast: 'up', squatSteady: 'dip', squatHigh: 'dip-small',
};
const ALL: Skill[] = ['swing', 'swing-small', 'dip', 'dip-small', 'straight', 'bent', 'soft', 'stiff', 'forward', 'up'];
export const pictureOf = (skill: string | undefined): Skill | null => (skill === undefined ? null : PICTURES[skill] ?? ALL.find((s) => s === skill) ?? null);

function Blank({ size }: { size: number }) {
  return (
    <View accessibilityElementsHidden>
      <Svg width={size} height={size} viewBox="0 0 100 100"><Circle cx={50} cy={50} r={46} fill={color.panel} stroke={color.line} strokeWidth={3} strokeDasharray="6 6" /></Svg>
    </View>
  );
}
export const SkillPicture: ComponentType<{ skill: Skill; size: number; moving?: boolean }> = Blank;
export const PlacePicture: ComponentType<{ place: Place; size: number }> = Blank;
export const SetupPicture: ComponentType<{ kind: 'lean' | 'friend'; size: number }> = Blank;
