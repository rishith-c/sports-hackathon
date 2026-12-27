import { gradeOne } from './grade';
import type { Attempt, FormState, Stat } from './types';

/** A camera can see a mistake without seeing enough to award an overall grade.
 * Missing checks give neither a correction nor credit for a clean attempt. */
export function feedback(attempt: Attempt, stats: Stat[]) {
  const measured = stats.filter(s => s.points > 0);
  const { checks, cue } = gradeOne(attempt, measured);
  return { clean: checks.length > 0 && checks.every(c => c.ok === true), correction: cue };
}

/** One line for the newest completed attempt. Redraws, countdown ticks and
 * camera updates must not repeat it. Playback uses the app's shared voice. */
export function coachUpdates(say: (cue: string) => void, silence: () => void) {
  let count = 0, resultShown = false, recording = false;
  return (state: FormState) => {
    if (state.phase === 'record' && state.seconds !== null) {
      recording = true;
      if (state.found <= count) return;
      count = state.found;
      if (state.correction && state.inView) say(state.correction);
    } else if (state.phase === 'record' && state.countdown !== null) {
      recording = true;
    } else if (state.phase === 'result') {
      if (resultShown) return;
      resultShown = true;
      // A clip, or a recording stopped immediately on the last rep. Do
      // not repeat the last live cue when Stop opens the score screen.
      if (state.attempts.length > count) {
        const cue = recording ? state.corrections?.at(-1) : state.fix?.cue ?? state.corrections?.find(Boolean);
        if (cue) say(cue);
      }
    } else if (state.phase !== 'reading') {
      if (recording || resultShown) silence();
      count = 0; resultShown = recording = false;
    }
  };
}
