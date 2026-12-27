import type { Rep, Rule } from '../contract';
import { DEEP, type FrontNumbers } from './front-pushup';

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const share = (v: number) => (v < 0.4 ? 'a third' : v < 0.58 ? 'half' : v < 0.7 ? 'two thirds' : 'three quarters');

/**
 * What a set of push-ups in front of the laptop looked like, in one line: what changed or was uneven, else what stayed the same. It
 * compares the player only with himself, so it holds at any distance. The limits are about twice what the same push-up differs from
 * one time to the next with a made-up player. Null when there is nothing to say for sure.
 */
export function frontWords(reps: Rep[]): string | null {
  const all = reps.flatMap((r) => ('front' in r ? [{ ...(r.front as FrontNumbers), down: r.downMs }] : [])), n = all.length;
  if (n < 3 || n < reps.length) return null;
  const depth = all.map((r) => r.depth).filter((d) => d !== null), lean = all.flatMap((r) => (r.left !== null && r.right !== null ? [r.left - r.right] : [])), out = all.map((r) => r.flare).filter((f) => f !== null), down = all.map((r) => r.down).filter((d) => d != null);
  const ends = (v: number[]) => (v.length === n && n > 3 ? [mean(v.slice(0, 2)), mean(v.slice(-2))] : null), deep = ends(depth), time = ends(down);

  if (deep && deep[0] - deep[1] > 0.15) return `Your last two went only ${share(deep[1] / deep[0])} as deep as your first two.`;
  for (const side of [1, -1]) {
    const over = lean.filter((d) => d * side > 0.15).length;
    if (over >= 2 && over * 2 > n) return `You leaned to your ${side > 0 ? 'left' : 'right'} in ${over} of ${n}.`;
  }
  if (out.length * 2 > n && middle(out) > 65) return 'Your elbows point almost straight out to the side. Bring them in a little.';
  if (time && time[1] < 0.6 * time[0] && time[0] - time[1] > 300) return `You took ${seconds(time[0])} to go down at first and ${seconds(time[1])} at the end.`;
  if (depth.length === n && Math.min(...depth) >= DEEP && Math.max(...depth) - Math.min(...depth) < 0.2) return `All ${n} went equally deep.`;
  return null;
}

/** What nobody can see from the front although this lesson asks for it. */
export const frontUnseen = (reps: Rep[], rules: Rule[]): string | null =>
  (reps.length && reps.every((r) => 'front' in r) && rules.some((r) => r.metric === 'lineOff') ? "From the front I can't see if your body is straight." : null);
