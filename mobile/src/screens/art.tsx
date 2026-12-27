import type { ComponentType } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { SKILLS, type Skill } from '../art';
import { color } from './theme';

/** The only door to the pictures in ../art, so a screen never cares which ones have landed. */
export { Mascot, PlacePicture, SkillPicture, type Skill } from '../art';
export { SkillIcon } from '../art/SkillIcon';

/** The picture for a skill id of src/ai/skills.ts. */
const PICTURES: Record<string, Skill> = {
  arms: 'swing', dip: 'dip', quickDip: 'dip-small', legs: 'straight', landing: 'soft', angle: 'forward', jumpUp: 'up',
  squatDeep: 'squat', squatSlow: 'squat', squatSmooth: 'squat', squatFast: 'squat', squatSteady: 'squat', squatHigh: 'squat',
  pushLine: 'pushup', pushDeep: 'pushup', pushSlow: 'pushup', pushSmooth: 'pushup', pushFast: 'pushup', pushHead: 'pushup', pushHigh: 'pushup',
};
export const pictureOf = (skill: string | undefined): Skill | null => (skill === undefined ? null : PICTURES[skill] ?? SKILLS.find((s) => s === skill) ?? null);

/** Stand-in until ../art has the real one. */
export const SetupPicture: ComponentType<{ kind: 'lean' | 'friend'; size: number }> = ({ size }) => (
  <View accessibilityElementsHidden>
    <Svg width={size} height={size} viewBox="0 0 100 100"><Circle cx={50} cy={50} r={46} fill={color.panel} stroke={color.line} strokeWidth={3} strokeDasharray="6 6" /></Svg>
  </View>
);
