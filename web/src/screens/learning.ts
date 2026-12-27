import { currentLesson, judge, lessonById, levelOf, starsFor, statusOf, streakOn, todayOn } from '../learn';
import type { Earned, Progress, Unit } from '../learn';
import type { GameSpec, Rep } from '../contract';
import { bestStreak } from './stats';

export function pathData(units: Unit[], progress: Progress, now: Date) {
  const lessons = units.flatMap(unit => unit.lessons);
  const current = currentLesson(progress, lessons);
  const daily = todayOn(progress, now);
  const path = units.map(unit => {
    const steps = unit.lessons.map((lesson, i) => ({
      lesson,
      status: statusOf(progress, lesson.id, lessons),
      stars: starsFor(progress, lesson.id),
      current: lesson.id === current?.id,
      trophy: i === unit.lessons.length - 1,
    }));
    return { unit, steps, completed: steps.filter(step => step.status === 'done').length };
  });
  return {
    path, current, daily,
    fraction: Math.min(1, daily.xp / daily.goal),
    streak: streakOn(progress, now).days,
    level: levelOf(progress.xp),
    completed: path.reduce((sum, u) => sum + u.completed, 0),
    total: lessons.length,
    stars: lessons.reduce((sum, lesson) => sum + starsFor(progress, lesson.id), 0),
  };
}

export type PathData = ReturnType<typeof pathData>;

export function rewards(spec: GameSpec, reps: Rep[], earned?: Earned) {
  const result = earned ?? judge(spec, reps);
  const measured = earned?.measured !== false && result.quality !== null;
  return {
    measured,
    quality: measured && result.quality !== null ? Math.round(result.quality * 100) : null,
    stars: measured ? result.stars : 0,
    // Only the learning module can award XP. A legacy call still shows the score.
    xp: earned?.xp ?? null,
    best: measured ? bestStreak(spec, reps) : null,
    unlocked: earned?.unlocked ? lessonById(earned.unlocked) : null,
  };
}
