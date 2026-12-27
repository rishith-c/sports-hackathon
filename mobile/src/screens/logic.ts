import { useEffect, useState } from 'react';
import { isJump } from '../../../web/src/contract';
import { currentLesson, starsFor, statusOf, streakOn, todayOn } from '../../../web/src/learn';
import type { FlowState, Moment } from '../flow/types';
import { useFeel } from './parts';
import type { GoalPath, LessonStatus, PathLesson, Progress } from './props';
import { motion } from './theme';

/** What the screens work out from their props, apart from how it is drawn. A new look keeps this file and words.ts. */

export interface PathStep { lesson: PathLesson; status: LessonStatus; stars: number }

/** Lessons done on a path: the ones with a star. */
export const doneIn = (path: GoalPath, progress: Progress) => path.lessons.filter((l) => starsFor(progress, l.id) > 0).length;

/** The home path: every step with its lock and stars, the next lesson, and the one the player looks at. */
export function pathView(path: GoalPath, progress: Progress, now: Date, picked: string | null) {
  const steps: PathStep[] = path.lessons.map((lesson) => ({ lesson, status: statusOf(progress, lesson.id, path.lessons), stars: starsFor(progress, lesson.id) }));
  const id = currentLesson(progress, path.lessons)?.id;
  const next = path.lessons.find((l) => l.id === id) ?? null;
  const shown = steps.find((s) => s.lesson.id === picked) ?? steps.find((s) => s.lesson === next) ?? steps[steps.length - 1]!;
  return { steps, next, shown, done: doneIn(path, progress), streak: streakOn(progress, now), today: todayOn(progress, now) };
}

/**
 * The order of an answer: the replay ends, the number lands with the voice that says it, then the answer comes with its
 * sound. Seeing the jump again takes neither away. `n` is the jump it is about.
 */
export function useReveal(moment: Moment | null, n: number | undefined, tone: 'green' | 'red' | 'court'): { landed: boolean; open: boolean } {
  const feel = useFeel();
  const over = moment === 'end';
  const [landed, setLanded] = useState(over);
  const [open, setOpen] = useState(over);
  useEffect(() => { setLanded(over); setOpen(over); }, [n]);
  useEffect(() => {
    if (!over || open) return;
    setLanded(true);
    const id = setTimeout(() => { setOpen(true); if (tone === 'green') feel.right(); else if (tone === 'red') feel.wrong(); }, motion.answer);
    return () => clearTimeout(id);
  }, [over]);
  return { landed, open };
}

/** What the player reads from three metres away, and the smaller line under it. `ok` means nothing has to change. `number` stands in for `far` when reps are counted. */
export interface Line { id: string; far: string; near: string; ok?: boolean; number?: number }

export function filmingLine({ step, lesson, game, cue, todo, hold, measuring, problem, paused, camera }: Pick<FlowState, 'step' | 'lesson' | 'game' | 'cue' | 'hold' | 'todo' | 'measuring' | 'problem' | 'paused' | 'camera'>): Line {
  const jump = lesson ? isJump(lesson.spec.exercise) : true;
  if (step === 'setup') {
    if (camera !== 'on' && !todo) return { id: 'wait', far: 'One moment', near: 'The camera is starting.' };
    switch (todo) {
      case 'step-in': return { id: 'in', far: 'Step in', near: 'Stand side on, about three big steps from the phone.' };
      case 'show-feet': return { id: 'feet', far: 'Show your feet', near: 'Your whole body has to be in the picture, floor included.' };
      case 'stand-still': return { id: 'still', far: 'Stand still', near: 'Two seconds, then we go.' };
      case 'get-into-position': return { id: 'position', far: 'Get ready', near: lesson?.spec.exercise === 'pushup' ? 'Arms straight, body in one line, side on.' : 'Stand tall, side on to the phone.' };
      case null: return { id: 'hold', far: hold > 0 ? 'Hold it' : 'Looking good', near: 'Stay there and wait for “go”.', ok: true };
    }
  }
  if (paused === 'lost') return { id: 'lost', far: 'Come back', near: 'You left the picture. It goes on as soon as you are back.' };
  if (paused === 'away') return { id: 'away', far: 'Paused', near: 'Nothing is counted while you are away.' };
  if (measuring) return { id: 'got', far: 'Got it!', near: 'Measuring your jump.', ok: true };
  if (problem) return { id: 'again', far: 'Once more', near: problem };
  if (jump) return { id: 'jump', far: 'Jump!', near: cue?.text ?? lesson?.teaches ?? '', ok: true };
  return { id: 'reps', far: '', near: cue?.text ?? lesson?.teaches ?? '', number: game?.rep ?? 0 };
}
