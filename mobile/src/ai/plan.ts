import type { CoachNote, GameSpec, Rep } from '../../../web/src/contract';
import type { GoalPath } from '../flow/types';
import { adviceIn, buildPath, careFor, gameFor, hintFor, skillInWords, type RawPath } from './path';
import { movementHint, newId, savedPath, tidyGoal } from './saved';
import { SKILLS, type SkillId } from './skills';

/** What modules/goal-ai offers. Passed in, so check/path.test.ts can run the same code with the Mac's model. */
export interface NativePlanner {
  status(): string;
  warmUp(): void;
  /** One of the two is set. `error` is 'declined' or 'failed'. */
  write(run: string, goal: string, hint: string): Promise<{ json?: string; error?: string }>;
  /** Which skill the words are about, 'other', or '' when the AI could not say. */
  skill(exercise: string, advice: string): Promise<string>;
  stop(run: string): void;
  addListener(event: 'part', on: (e: { run: string; json: string }) => void): { remove(): void };
}

export type AiStatus = 'ready' | 'off' | 'unsupported' | 'downloading' | 'missing';
type Why = Exclude<AiStatus, 'ready'> | 'empty' | 'slow' | 'declined' | 'failed';

/** Said on screen when the path was not written by the AI. */
export const NOTES: Record<Why, string> = {
  off: 'Apple Intelligence is off, so this is a saved path. You can turn it on in Settings.',
  unsupported: 'This phone does not have Apple’s on-device AI, so this is a saved path.',
  downloading: 'Apple’s on-device AI is still downloading, so this is a saved path. Try again later.',
  missing: 'This version of the app has no on-device AI, so this is a saved path.',
  empty: 'You did not write a goal, so this is a saved path to start with.',
  slow: 'The AI took too long, so this is a saved path.',
  declined: 'Apple’s AI would not work with those words, so this is a saved path.',
  failed: 'The AI could not finish this one, so this is a saved path.',
};

const parse = (json: string): RawPath | null => { try { return JSON.parse(json) as RawPath; } catch { return null; } };

export function createPlanner(native: NativePlanner | null, limitMs = 12_000) {
  function aiStatus(): AiStatus {
    try { return (native?.status() as AiStatus | undefined) ?? 'missing'; } catch { return 'missing'; }
  }

  /** Call it when the player starts to type. It loads the model, so the first lesson comes sooner. */
  function warmUp(): void {
    try { native?.warmUp(); } catch { /* The path is only a little slower without it. */ }
  }

  /** Never throws, and answers within the limit. onLesson gets the path so far each time a lesson is finished. */
  async function planPath(goal: string, onLesson?: (soFar: GoalPath) => void): Promise<GoalPath> {
    const id = newId();
    const words = tidyGoal(goal);
    const saved = (why: Why) => savedPath(words, id, NOTES[why]);
    if (!words) return saved('empty');
    const status = aiStatus();
    if (!native || status !== 'ready') return saved(status === 'ready' ? 'missing' : status);

    let last: RawPath | null = null;
    let shown = 0;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sub: { remove(): void } | undefined;
    try {
      sub = native.addListener('part', (e) => {
        if (over || e.run !== id) return;
        last = parse(e.json) ?? last;
        const built = last && buildPath(last, words, id, false);
        if (built && built.path.lessons.length > shown) {
          shown = built.path.lessons.length;
          onLesson?.(built.path);
        }
      });
      const late = new Promise<{ json?: string; error?: string }>((done) => { timer = setTimeout(() => done({ error: 'slow' }), limitMs); });
      const answer = await Promise.race([native.write(id, words, hintFor(careFor(words)) || movementHint(words)), late]);
      over = true;
      if (!answer.json) native.stop(id);
      // Too late, but the skills were already chosen: finish the path the player has been watching.
      const raw = answer.json ? parse(answer.json) : ((last as RawPath | null)?.skills?.length ?? 0) >= 3 ? last : null;
      const built = raw && buildPath(raw, words, id, true);
      return built?.path ?? saved((answer.error as Why | undefined) ?? 'failed');
    } catch {
      return saved('failed');
    } finally {
      over = true;
      clearTimeout(timer);
      sub?.remove();
    }
  }

  /** The next game after Astra watched a jump: the same one, changed for the one thing to fix. Never throws. */
  async function nextGame(spec: GameSpec, note: CoachNote, reps: Rep[]): Promise<GameSpec> {
    if (!note.clear) return spec;
    const advice = adviceIn(note).slice(0, 300);
    let skill = '';
    if (native && aiStatus() === 'ready') {
      const late = new Promise<string>((done) => { setTimeout(() => done(''), 4000); });
      skill = await Promise.race([native.skill(spec.exercise, advice), late]).catch(() => '');
    }
    if (skill === 'other') return spec;
    return gameFor(spec, skill in SKILLS ? (skill as SkillId) : skillInWords(advice, spec.exercise), reps);
  }

  return { aiStatus, warmUp, planPath, nextGame };
}
