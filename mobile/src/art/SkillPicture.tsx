import { Actor } from './Actor';
import { around, SKILL_BOX, type Skill } from './skills';
import { SkillIcon } from './SkillIcon';

/**
 * One skill of a jump. Large, the character does it; `moving` sets it going. Under 80 points only the part that
 * matters is drawn, thick enough to read on a round button.
 */
export function SkillPicture({ skill, size, moving = false }: { skill: Skill; size: number; moving?: boolean }) {
  if (size < 80) return <SkillIcon skill={skill} size={size} />;
  return <Actor pose={skill} size={size} box={SKILL_BOX} under={around[skill].under} moves={moving} />;
}
