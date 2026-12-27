import { type Earned, finishGraded, type Progress, starsFor } from '../learn';

const idOf = (level: number) => `fight-${level + 1}`;
/** Three stars are only for a win. */
export const beaten = (p: Progress, level: number) => starsFor(p, idOf(level)) === 3;
/** What a fight is worth: a win everything, a lost one a part for each life the bot lost. */
export const worth = (won: boolean, knockouts: number) => (won ? 100 : 25 + 20 * Math.min(2, knockouts));

/** Writes a fight into the progress. Only punches that a sensor measured earn something. */
export function finishFight(p: Progress, level: number, won: boolean, knockouts: number, punches: number, now: Date): { progress: Progress; earned: Earned } {
  return finishGraded(p, { id: idOf(level), xp: 20 + 5 * level, optional: true }, punches > 0 ? [{ won: worth(won, knockouts), seen: 100 }] : [], 1, now, null);
}
