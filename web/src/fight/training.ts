import type { Tracking } from './tracking';

export const ROUND_TARGET = 10;

/** Only a visible return to guard shortly after a counted punch earns a return.
 * Neither a missing picture nor a guard held before the punch counts. */
export class ShadowRound {
  punches = 0;
  returns = 0;
  private due = -Infinity;
  private open = false;

  update(t: number, punches: number, tracking: Tracking) {
    if (!tracking.seen || t > this.due) this.open = false;
    if (punches > this.punches && this.punches < ROUND_TARGET) {
      this.punches = Math.min(punches, ROUND_TARGET);
      this.due = t + 1100;
      this.open = tracking.seen;
    } else if (this.open && tracking.guarding && tracking.ready) {
      this.returns++;
      this.open = false;
    }
  }
  get complete() { return this.punches >= ROUND_TARGET && !this.open; }
  cue(tracking: Tracking) {
    if (this.complete) return this.returns === ROUND_TARGET
      ? 'You returned to guard after every punch.'
      : 'Next round, bring both fists back to your cheeks after each punch.';
    if (!tracking.ready) return tracking.hint;
    if (this.open || !tracking.guarding) return 'Bring both fists back to your cheeks.';
    return this.punches % 2 ? 'Send your back hand straight out, then return.' : 'Jab with your front hand, then return.';
  }
}
