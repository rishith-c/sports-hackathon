import type { CourtView } from './types';

type Stage = CourtView & { load(): Promise<void> };

/** Screen callbacks keep this same view even if WebGL fails after the first draw.
 * The camera, file reader and grader never depend on the renderer. */
export function recoverCourt(create: () => Stage, report: (error: unknown) => void, seekFilm: (ms: number) => void): Stage {
  let stage: Stage | undefined;
  let start = 0;
  function lost(error: unknown) {
    stage = undefined;
    report(error);
    seekFilm(start);
  }
  try { stage = create(); } catch (error) { lost(error); }
  return {
    async load() {
      try { await stage?.load(); } catch (error) { if (stage) lost(error); }
    },
    show(what) {
      start = 'attempt' in what ? what.attempt.frames[0]?.t ?? 0 : 0;
      if (!stage) return seekFilm(start);
      try { stage.show(what); } catch (error) { lost(error); }
    },
    get moments() { return stage?.moments ?? []; },
    get playing() { return stage?.playing ?? false; },
    live: frame => stage?.live(frame),
    inset: px => stage?.inset(px),
    play: () => stage?.play(),
    pause: () => stage?.pause(),
    speed: rate => stage?.speed(rate),
    view: angle => stage?.view(angle),
    seek(ms) { if (stage) stage.seek(ms); else seekFilm(ms); },
    onTime: tell => stage?.onTime(tell) ?? (() => {}),
  };
}
