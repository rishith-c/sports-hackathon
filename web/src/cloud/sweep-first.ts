import type { JumpClip } from '../contract';
import type { JumpFilm } from '../film';
import type { View } from './scene';
import type { Sweep, SweepMoment } from './sweep';

/** Longer than this nobody waits for the sweep. And longer than this it does not last, also when the page is hidden. */
const WAIT_MS = 2200, STUCK_MS = 8500;

/**
 * Shows the sweep before the normal replay. `next` starts the replay, and is called exactly once: when the sweep has ended,
 * when there is no film, when it is not ready in time, and when anything in it goes wrong. After stop() nothing more comes.
 */
export function sweepFirst(stage: { show(v: View | null): void }, clip: JumpClip, film: Promise<JumpFilm | null> | null, next: () => void,
  o: { moment?(m: Exclude<SweepMoment, 'end'>): void; madeUp?: boolean; long?: boolean; late?: number | null } = {}): { stop(): void } {
  let over = false, sweep: Sweep | null = null, timer = setTimeout(() => go(), WAIT_MS);
  const stop = () => { over = true; clearTimeout(timer); };
  const go = () => { if (over) return; stop(); next(); };
  // The end is told from inside a picture. The stage changes its view only after that picture is done.
  const moment = (m: SweepMoment) => { if (over) return; if (m === 'end') setTimeout(go); else o.moment?.(m); };
  void (async () => {
    const { sweepFor, sweepMadeUp } = await import('./sweep-film');
    sweep = o.madeUp ? sweepMadeUp(clip, { moment }, o.long) : await sweepFor(clip, await film, { moment }, o);
    if (over) return sweep?.free();
    if (!sweep) return go();
    clearTimeout(timer); timer = setTimeout(go, STUCK_MS + (o.long ? 6000 : 0));
    stage.show(sweep);
  })().catch((e) => { console.error('No sweep', e); go(); });
  return { stop };
}
