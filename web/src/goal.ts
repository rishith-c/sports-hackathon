import { GoalPath } from '../server/goal/path';
import { NOTES, savedPath } from '../server/goal/saved';

export type { Card, GoalPath, PathLesson } from '../server/goal/path';
/** A path with no AI, at once. For practice, and for a page without the dev server. */
export { savedPath };

/** A little longer than the server gives itself. */
const LIMIT_MS = 15_000;

/**
 * Turns a goal into a path of 5 to 8 lessons. onPart gets the path so far each time a lesson is finished: always replace
 * the whole path, and at the end with what comes back. Never rejects. Without the AI it is a saved path, and `note` says so.
 */
export async function plan(goal: string, onPart?: (soFar: GoalPath) => void, signal?: AbortSignal): Promise<GoalPath> {
  try {
    const limit = AbortSignal.timeout(LIMIT_MS);
    const answer = await fetch('/api/path', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }),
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
  } catch { /* No server, too slow, or not a path. */ }
  return savedPath(goal, NOTES.missing);
}
