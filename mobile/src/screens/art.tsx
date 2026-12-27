import { SKILLS, type Skill } from '../art';

/** The only door to the pictures in ../art. */
export { Mascot, PlacePicture, Reward, SetupPicture, SkillPicture, type Skill } from '../art';
export { SkillIcon } from '../art/SkillIcon';

/** The picture for a skill id of src/ai/skills.ts. */
const PICTURES: Record<string, Skill> = {
  arms: 'swing', dip: 'dip', quickDip: 'dip-small', legs: 'straight', landing: 'soft', angle: 'forward', jumpUp: 'up',
  squatDeep: 'squat', squatSlow: 'squat', squatSmooth: 'squat', squatFast: 'squat', squatSteady: 'squat', squatHigh: 'squat',
  pushLine: 'pushup', pushDeep: 'pushup', pushSlow: 'pushup', pushSmooth: 'pushup', pushFast: 'pushup', pushHead: 'pushup', pushHigh: 'pushup',
};
export const pictureOf = (skill: string | undefined): Skill | null => (skill === undefined ? null : PICTURES[skill] ?? SKILLS.find((s) => s === skill) ?? null);
