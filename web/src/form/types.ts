import type { Earned, Lesson, LessonStatus, Progress, Stars } from '../learn';
import type { AirSample, HeadStatus } from '../head';
import type { PoseFrame, Side } from '../types';

/**
 * Record a movement, then grade its form. The same few shapes serve every movement: a jump shot, a throw, a jump, a push-up.
 * Measuring, lessons, the 3D court and the screens hand these to each other.
 * Every number comes from the player's own film. A value is null when the film did not show it: never fill in a guess.
 */

/** How to fix one thing, in words a ten-year-old understands. */
export interface Tip {
  /** Eight words at most, to say out loud. */
  cue: string;
  title: string;
  how: string[];
}

/** One number that shows good form. */
export interface Stat {
  id: string;
  /** For the table, such as "Elbow at the set point". */
  label: string;
  unit: '°' | 's' | 'cm' | 'm/s' | '×' | '°/s' | 'g' | '/min';
  /** From and to, both good. */
  good: [from: number, to: number];
  /** Share of the score. All stats of a lesson add up to 100. 0 is shown but not graded. */
  points: number;
  /** What to say when the number is under or over the good range. */
  low?: Tip;
  high?: Tip;
  /** The same number measured by this app on the 3D movement of players, by player id (see players.ts). */
  pros?: Record<string, number>;
  /** Felt by an AirPod and not seen by the camera. Left out of the table when no AirPod was worn. */
  from?: 'airpods';
}

/** A tracked picture. `hidden` lists joints that lie outside of the picture: the tracker only guesses those. */
export interface Picture extends PoseFrame { hidden?: number[] }

/** One shot, throw, jump or repetition, cut out of a film. The 3D athlete replays `frames`. */
export interface Attempt {
  skill: string;
  side: Side;
  /** On the film's own clock, in milliseconds. 0 is the start of the film, so film.currentTime = t / 1000. */
  frames: PoseFrame[];
  /** Named moments in order, on the clock of the frames in milliseconds. They are the marks on the time bar. */
  moments: { label: string; t: number }[];
  /** A push-up seen from the front can show depth without showing an elbow angle. */
  frontDepth?: number | null;
  flaw?: string | null;
  /** By stat id, in the unit of the stat. */
  values: Record<string, number | null>;
}

/** What else is known about a film. */
export interface Extra {
  /** The player's height in centimetres. Without it there is no broad jump distance. */
  height?: number | null;
  /** AirPod readings on the film's own clock. */
  air?: AirSample[];
  place?: AirPlace | null;
}
/** Where one AirPod is worn. In the shooting or throwing hand it feels the wrist, in the ears the head. */
export type AirPlace = 'ears' | 'hand';

/** What the app can record and grade. */
export interface Skill {
  id: string;
  /** "Jump shot" */
  name: string;
  group: 'Shooting' | 'Handles' | 'Throwing' | 'Jumps' | 'Strength';
  /** One and many: ['shot', 'shots']. */
  noun: [one: string, many: string];
  /** How to stand for the camera, in one short line. */
  setup: string;
  /** Finds every finished attempt in a film, oldest first. */
  find(frames: PoseFrame[], more?: Extra): Attempt[];
  /** Everything it can grade. A lesson picks one or two of these, the last lesson all of them. */
  stats: Stat[];
}
export type SkillInfo = Pick<Skill, 'id' | 'name' | 'group' | 'noun' | 'setup'> & { done: number; total: number; /** Best form score so far, 0 to 100. */ best: number | null };

export interface FormLesson extends Lesson {
  skill: string;
  /** How many attempts it asks for. */
  attempts: number;
  stats: Stat[];
  /** Whose movement the 3D athlete shows first: an id from players.ts. Null shows the skill's own demonstration. */
  pro: string | null;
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
export interface Fix extends Tip { stat: Stat; /** What was measured against what was asked, one true sentence. */ fact: string }

interface Common {
  match?: import('./competition').Match;
  progress: Progress;
  /** Something to tell the player, such as a camera problem. */
  message: string | null;
  /** The player's height in centimetres, when it was typed in. */
  height?: number | null;
  /** The player from players.ts that is being copied, by id. lesson.pro is already this player when they show the movement. */
  player?: string | null;
  /** AirPods through the Mac bridge. status is 'streaming' when readings arrive. */
  airpods?: { status: HeadStatus; place: AirPlace | null };
}
export interface CameraChoice { id: string; label: string }
export type FormState =
  /** The player picks a movement at the top, and its path of lessons shows below. */
  | Common & { phase: 'home'; skills: SkillInfo[]; skill: SkillInfo; path: PathStep[]; current: string | null }
  | Common & { phase: 'lesson'; skill: SkillInfo; lesson: FormLesson }
  /** The camera is open in `video`. countdown runs 3, 2, 1. seconds counts while it records. Both are null before the player presses Record. */
  | Common & { phase: 'record'; skill: SkillInfo; lesson: FormLesson; video: HTMLVideoElement | null; camera: 'starting' | 'on' | 'blocked'; countdown: number | null; seconds: number | null; /** A whole body is in the picture. */ inView: boolean; found: number;
    /** Counted attempts stay distinct from those that passed the form checks. */
    clean?: number; unverified?: number; correction?: string | null;
    /** Cameras to choose from, the iPhone first, and the one in use. */
    cameras?: CameraChoice[]; cameraId?: string | null;
    /** One line that helps to stand right, such as "Step back, your feet are cut off". */
    hint?: string | null }
  /** The film is being read. `done` runs from 0 to 1. */
  | Common & { phase: 'reading'; skill: SkillInfo; lesson: FormLesson; done: number; found: number }
  | Common & {
    phase: 'result'; skill: SkillInfo; lesson: FormLesson;
    /** Empty when no attempt was found in the film. `message` says what to try. */
    attempts: Graded[];
    /** Whole-movement checks, independent of lesson points. */
    clean?: number; unverified?: number; corrections?: (string | null)[];
    /** Form score of the whole set, 0 to 100. */
    score: number | null;
    earned: Earned; rows: StatRow[]; fix: Fix | null;
    /** The best thing in this set, one true sentence. */
    good: string | null;
    /** The player's best attempt of this movement before this set, to stand beside the new one. Null when there is none. */
    best?: { attempt: Attempt; score: number } | null;
    next: FormLesson | null;
    /** The film as a link that only works on this page, to watch beside the athlete. */
    film: string | null;
  };

/** What the buttons call. Made by session.ts. */
export interface FormActions {
  compete?(id: string): void;
  passTurn?(): void;
  /** Shows another movement's path. */
  pick(skill: string): void;
  /** Opens a lesson from the path. */
  choose(lesson: string): void;
  /** Grades everything about this movement at once, outside the path. */
  check(): void;
  openCamera(): void;
  /** Switches to another camera, by its id. */
  useCamera(id: string): void;
  /** The player's height in centimetres, kept for next time. */
  setHeight(cm: number | null): void;
  /** Copy this player from the library, kept for next time. Null goes back to the lesson's own. */
  copy(player: string | null): void;
  /** Where the AirPod is worn. Null turns AirPods off. */
  wear(place: AirPlace | null): void;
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

/** Who stands beside an attempt: a player from the library by id (playersFor(skill) lists them), the app's own demonstration of that movement, or another attempt, such as the player's best one. */
export type Beside = string | 'demo' | Attempt | null;
/** What the 3D court shows. Two athletes move in step: both are at the same named moment at the same time. The court writes their names over their heads. */
export type Showing = { /** An id from players.ts. */ pro: string; /** One of that player's skills. The first one when left out. */ skill?: string } | { demo: string } | { attempt: Attempt; beside: Beside } | { live: true };
export type View = 'follow' | 'side' | 'front' | 'back';
export interface Inset { top: number; bottom: number; left: number; right: number }

/** The gym and the athletes behind the panels. Made by web/src/arena. The screens own the buttons and the time bar. */
export interface CourtView {
  show(what: Showing): void;
  /** The player right now, while the court shows { live: true }. */
  live(frame: PoseFrame | null): void;
  play(): void;
  pause(): void;
  readonly playing: boolean;
  /** 1 is real speed. Slower than that slows down the part that matters. */
  speed(rate: number): void;
  seek(t: number): void;
  view(v: View): void;
  /** Pixels the panels cover. The athlete stays in the space that is left. */
  inset(px: Inset): void;
  /** Named moments of what is shown, on the same clock as onTime. */
  readonly moments: { label: string; t: number }[];
  /** Every picture: where we are, and where it starts and ends. Returns a function that ends it. */
  onTime(tell: (t: number, from: number, to: number) => void): () => void;
}
