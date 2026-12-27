import type { ReactNode } from 'react';

export type { CoachView, DayBest, FlowActions, FlowState, GoalPath, Pairing, PathLesson, QuizCard, Summary, Verdict } from '../flow/types';
export type { Earned, LessonStatus, Progress } from '../../../web/src/learn';

/** One day on the streak calendar, such as 2026-12-27. */
export interface Day { day: string; trained: boolean }

/** The camera picture or the film, handed in by App, so nothing here imports a native module. */
export type Slot = ReactNode;
