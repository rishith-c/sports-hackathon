import { GoalPath } from '../server/goal/path';
import { savedPath } from '../server/goal/saved';
import type { Saw } from '../server/goal/saw';

export type { Card, GoalPath, PathLesson } from '../server/goal/path';
/** A path with no AI, at once. For practice, and for a page without the dev server. */
export { savedPath };

/** The page on the web, not the one on the player's own laptop. There a goal passes through our computer on its way. */
export const AWAY = typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1|\[::1\]|.*\.local)$/.test(location.hostname);
/** Shown wherever a goal is typed. */
export const GOES = `Your goal goes to Astra at OpenAI, which writes the path.${AWAY ? ' On the way it passes through our own computer.' : ''}`;
/** Said wherever the page asks for pictures of the player. */
export const PICTURES = `Pictures go to OpenAI${AWAY ? ', through our own computer' : ''}.`;

/** Nobody waits longer than this. Astra has 9 seconds, and the answer of this Mac is ready by then. On the web the way there and back took up to 5 seconds more. */
const LIMIT_MS = AWAY ? 20_000 : 10_000;
export const LATE = 'Astra did not answer in time, so this is a saved path.', GONE = 'Astra could not be reached, so this is a saved path.';

/**
 * Turns a goal into a path of 5 to 8 lessons. onPart gets the path so far each time a lesson is finished: always replace
 * the whole path, and at the end with what comes back. Never rejects. Without the AI it is a saved path, and `note` says so.
 */
export async function plan(goal: string, onPart?: (soFar: GoalPath) => void, signal?: AbortSignal, saw?: Saw): Promise<GoalPath> {
  let note = GONE;
  const limit = AbortSignal.timeout(LIMIT_MS);
  try {
    const answer = await fetch('/api/path', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal, saw }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    if (answer.ok && answer.body) {
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        const lines = (text + r.value).split('\n');
        text = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const said = JSON.parse(line) as { part?: unknown; path?: unknown };
          if (said.path) return GoalPath.parse(said.path);
          if (said.part) onPart?.(GoalPath.parse(said.part));
        }
      }
    }
    if (!answer.ok && ((await answer.json().catch(() => null)) as { why?: string } | null)?.why === 'busy') note = 'Many people are asking Astra right now, so this is a saved path.';
  } catch { /* No server, too slow, or not a path. */ if (limit.aborted) note = LATE; }
  return savedPath(goal, note, undefined, saw);
}
