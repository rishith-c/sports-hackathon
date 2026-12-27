import Svg from 'react-native-svg';
import { still } from './Actor';
import { ICON, skillIcon } from './icons';
import type { Skill } from './skills';

export function SkillIcon({ skill, size }: { skill: Skill; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={`-5 -5 ${ICON + 10} ${ICON + 10}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {still(skillIcon[skill])}
    </Svg>
  );
}
