import type { AutoState } from './auto';
import type { GameSpec, JumpClip, Rule } from './contract';

/** Astra gets this long for a jump. After that the game goes on without it. */
export const ASTRA_MS = 12_000;
const WAITS = 'Got it. Walk back, I’m looking at it.', BACK = 'Got it. Walk back.';
/**
 * How far off a measurement was at most on four real broad jumps, read by two trackers and against take-offs and landings seen
 * in the film. A line of our own needs a miss bigger than that. The arm swing and the legs at take-off were not steady enough.
 */
export const OFF = { lowAngle: 10, landAngle: 10, takeoffAngle: 9 };

/** Our own line about this jump, or null when nothing was missed by more than the measurement can be off. */
export function sureCue({ rules }: Pick<GameSpec, 'rules'>, { rep }: Pick<JumpClip, 'rep'>): string | null {
  return rules.find(({ metric, is, value }) => {
    const v = rep[metric], off = (OFF as Partial<Record<Rule['metric'], number>>)[metric];
    return v != null && off !== undefined && (is === 'atMost' ? v - value : value - v) > off;
  })?.cue ?? null;
}

/**
 * The one line after a jump, for the screen and the voice. Astra's own words when they are there. Until then, for 12 seconds, that it
 * looks. Our own line only when Astra is off, has nothing to say or did not answer in time.
 */
export function advice(spec: Pick<GameSpec, 'rules'>, clip: JumpClip, astra: Pick<AutoState, 'on' | 'k' | 'fix' | 'clip'> | null, now: number): { waits: boolean; fix: string } {
  const on = !!astra?.on && !clip.madeUp, about = on && astra.clip === clip;
  if (about && astra.fix) return { waits: false, fix: astra.fix };
  if (on && !(about && (astra.k === 'no' || astra.k === 'note')) && now - clip.land < ASTRA_MS) return { waits: true, fix: WAITS };
  return { waits: false, fix: sureCue(spec, clip) ?? BACK };
}
