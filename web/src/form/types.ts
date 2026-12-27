import type { Earned, Lesson, LessonStatus, Progress, Stars } from '../learn';
import type { PoseFrame, Side } from '../types';

/**
 * Record a movement, then grade its form. The same few shapes serve every movement: a jump shot, a throw, a jump, a push-up.
 * Measuring, lessons, the 3D court and the screens hand these to each other.
 * Every number comes from the player's own film. A value is null when the film did not show it: never fill in a guess.
 */

/** One number that shows good form. */
export interface Stat {
  id: string;
  /** For the table, such as "Elbow at the set point". */
  label: string;
  unit: '°' | 's' | 'cm' | 'm/s' | '×';
  /** From and to, both good. */
  good: [from: number, to: number];
  /** Share of the score. All stats of a lesson add up to 100. 0 is shown but not graded. */
  points: number;
  /** Said when it is missed, eight words at most. */
  cue: string;
  /** The fix, in words a ten-year-old understands. */
  title: string;
  how: string[];
  /** The same number measured on Klay Thompson's and Ray Allen's rebuilt shots. Jump shot only. */
  pros?: { klay: number; ray: number };
}

/** One shot, throw, jump or repetition, cut out of a film. The 3D athlete replays `frames`. */
export interface Attempt {
  side: Side;
  frames: PoseFrame[];
  /** Named moments in order, on the clock of the frames in milliseconds. They are the marks on the time bar. */
  moments: { label: string; t: number }[];
  /** By stat id, in the unit of the stat. */
  values: Record<string, number | null>;
}

/** What the app can record and grade. */
export interface Skill {
  id: string;
  /** "Jump shot" */
  name: string;
  group: 'Shooting' | 'Throwing' | 'Jumps' | 'Strength';
  /** One and many: ['shot', 'shots']. */
  noun: [one: string, many: string];
  /** How to stand for the camera, in one short line. */
  setup: string;
  /** Finds every finished attempt in a film, oldest first. */
  find(frames: PoseFrame[]): Attempt[];
  /** Everything it can grade. A lesson picks one or two of these, the last lesson all of them. */
  stats: Stat[];
}
export type SkillInfo = Pick<Skill, 'id' | 'name' | 'group' | 'noun' | 'setup'> & { done: number; total: number; /** Best form score so far, 0 to 100. */ best: number | null };

export interface FormLesson extends Lesson {
  skill: string;
  /** How many attempts it asks for. */
  attempts: number;
  stats: Stat[];
  /** Whose movement the 3D athlete shows first. Null shows the skill's own demonstration. */
  pro: 'klay' | 'ray' | null;
}
export interface PathStep { lesson: FormLesson; status: LessonStatus; stars: Stars }

export interface Graded {
  attempt: Attempt;
  /** 0 to 100, or null when nothing in the lesson could be seen. */
  score: number | null;
  checks: { stat: Stat; value: number | null; ok: boolean | null }[];
  /** The cue of the check that cost the most, or null when everything seen was good. */
  cue: string | null;
}

/** One line of the stats table. */
export interface StatRow {
  stat: Stat;
  /** Middle of all attempts that showed it. Null: not seen in this film. */
  you: number | null;
  ok: boolean | null;
  /** How far the attempts differ from each other. Small means the same every time. Null with fewer than two. */
  spread: number | null;
}

/** The one thing to change next. */
export interface Fix { stat: Stat; /** What was measured against what was asked, one true sentence. */ fact: string }

interface Common { progress: Progress; /** Something to tell the player, such as a camera problem. */ message: string | null }
export type FormState =
  /** The player picks a movement at the top, and its path of lessons shows below. */
  | Common & { phase: 'home'; skills: SkillInfo[]; skill: SkillInfo; path: PathStep[]; current: string | null }
  | Common & { phase: 'lesson'; skill: SkillInfo; lesson: FormLesson }
  /** The camera is open in `video`. countdown runs 3, 2, 1. seconds counts while it records. Both are null before the player presses Record. */
  | Common & { phase: 'record'; skill: SkillInfo; lesson: FormLesson; video: HTMLVideoElement | null; camera: 'starting' | 'on' | 'blocked'; countdown: number | null; seconds: number | null; /** A whole body is in the picture. */ inView: boolean; found: number }
  /** The film is being read. `done` runs from 0 to 1. */
  | Common & { phase: 'reading'; skill: SkillInfo; lesson: FormLesson; done: number; found: number }
  | Common & {
    phase: 'result'; skill: SkillInfo; lesson: FormLesson;
    /** Empty when no attempt was found in the film. `message` says what to try. */
    attempts: Graded[];
    /** Form score of the whole set, 0 to 100. */
    score: number | null;
    earned: Earned; rows: StatRow[]; fix: Fix | null;
    /** The best thing in this set, one true sentence. */
    good: string | null;
    next: FormLesson | null;
    /** The film as a link that only works on this page, to watch beside the athlete. */
    film: string | null;
  };

/** What the buttons call. Made by session.ts. */
export interface FormActions {
  /** Shows another movement's path. */
  pick(skill: string): void;
  /** Opens a lesson from the path. */
  choose(lesson: string): void;
  /** Grades everything about this movement at once, outside the path. */
  check(): void;
  openCamera(): void;
  /** Starts the countdown, then records. */
  record(): void;
  /** Ends the recording and grades it. */
  stop(): void;
  /** Grades a film from the laptop. It is read in the page and never leaves it. */
  clip(file: File): void;
  again(): void;
  next(): void;
  back(): void;
}
