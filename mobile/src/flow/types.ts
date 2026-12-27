import type { CoachNote, Exercise, GameSpec, GameState, JumpClip, Place, Rep, RepMetrics } from '../../../web/src/contract';
import type { Earned, Lesson, Progress } from '../../../web/src/learn';
import type { CoachState as ClipState, PairResult } from '../coach/types';
import type { AirPodsEvent, BodyEvent, FromStage, ToStage } from '../link';

/**
 * Where the app is. The screens draw one of these, and nothing else decides it.
 *
 * goal → building → path. A lesson from the path: cards, place, then for every jump setup, jump, answer, and coach when a
 * film was sent, with rest between sets, then complete, and back to the path.
 * Push-ups and squats: jump is the whole set, with no answer and no coach.
 * you and settings open over the path.
 */
export type Step = 'goal' | 'building' | 'path' | 'cards' | 'place' | 'setup' | 'jump' | 'answer' | 'coach' | 'rest' | 'complete' | 'you' | 'settings';

/** off: not running. looking: running, but it does not see the player. on: working. */
export type SensorState = 'off' | 'looking' | 'on';
export type Moment = Extract<FromStage, { k: 'moment' }>['at'];

/** One quick question. `skill` names the picture for an answer, for screens that draw one. */
export interface QuizCard { ask: string; answers: { text: string; skill?: string }[]; right: number; because: string }

export interface PathLesson extends Lesson {
  place: Place;
  /** Why the AirPods go there, in one or two plain sentences. */
  placeWhy: string;
  card: QuizCard | null;
  /** What it teaches, as the id in src/ai/skills.ts. */
  skill: string;
}

/** The lessons that lead to one goal, in the player's own words. */
export interface GoalPath {
  id: string;
  goal: string;
  title: string;
  exercise: Exercise;
  lessons: PathLesson[];
  /** One to three plain sentences for the top of the path, such as that this goal itself cannot be measured. Always show it. */
  why: string;
  /** Who wrote it. The screen shows it. */
  source: 'on-device-ai' | 'saved';
  /** Why the saved one was used, in plain words. */
  note?: string;
}

/** The best measured jump of one day. Made-up jumps never go in. */
export interface DayBest { day: string; exercise: 'broadjump' | 'highjump'; cm: number; offCm: number | null }

export interface CoachView {
  /** off: Astra cannot be asked for this jump. ask: waits for the player to tap. */
  state: 'off' | 'ask' | 'sending' | 'watching' | 'done' | 'failed';
  /** 0 to 1 while sending. */
  part: number;
  /** Look at note.clear first: false means the film could not be judged, and `why` and `fix` say how to film the next one. */
  note: CoachNote | null;
  /** One plain sentence when it failed or is off. */
  why: string | null;
  /** Failed, but the same film can be tried again with sendFilm(). */
  again: boolean;
  /** Which jump this is about, as Rep.n. A note can arrive after the player moved on. */
  n: number | null;
}

export interface Pairing { state: 'none' | 'looking' | 'paired' | 'failed'; why: string | null }

/** Everything the screens need. A new object is made only when something in it changed. */
export interface FlowState {
  step: Step;
  /** False for a moment at launch, while saved goals and progress are read. */
  loaded: boolean;
  /** True when body and AirPods are made up. The screens must then say so, on every step. Nothing from practice is saved. */
  practice: boolean;

  // Goals and lessons
  paths: GoalPath[];
  /** The open path. While step is building it grows lesson by lesson. */
  path: GoalPath | null;
  building: boolean;
  /** The lesson being played, or null. */
  lesson: PathLesson | null;
  /** The answer the player tapped on the card, or null. */
  answered: number | null;
  /** Straight from web/src/learn. Use statusOf(progress, id, path.lessons) for locks and stars. */
  progress: Progress;
  /** Step complete: what this lesson earned. */
  earned: Earned | null;
  /** Calendar days trained, oldest first, such as 2026-12-27. */
  days: string[];
  history: DayBest[];
  pairing: Pairing;

  // The game
  /** Set, rep, score, streak, form. Null until a lesson starts. */
  game: GameState | null;
  /** The one thing to do on the next jump or rep, and who said it. */
  cue: { text: string; from: 'rule' | 'astra' } | null;
  /** The player's own height. Without it there is no distance. Kept between sessions. */
  bodyHeightCm: number | null;
  /** Step setup: 0 to 1, how much of the two second hold is done. 0 when out of position. */
  hold: number;
  /** Step setup: what to do to be ready, or null when the position is right. */
  todo: 'step-in' | 'show-feet' | 'stand-still' | 'get-into-position' | null;
  /** 3, 2, 1 at the end of setup. */
  count: 3 | 2 | 1 | null;
  /** Step jump: the jump was seen and its film is being measured. */
  measuring: boolean;
  /** One plain sentence when the last jump could not be measured. The player just jumps again. */
  problem: string | null;
  /** Step rest: whole seconds left. */
  restLeft: number | null;
  /** Step jump: why nothing is being counted right now. Carries on by itself when the player is back. */
  paused: 'lost' | 'away' | null;
  camera: SensorState;
  airpods: SensorState;
  /** One plain sentence for a sensor that cannot run at all, for example because permission was refused. */
  trouble: { camera: string | null; airpods: string | null };
  /** Every rep or jump of this lesson, in order, across sets. */
  reps: Rep[];
  /** Every measured jump of this lesson, in order. Empty for push-ups and squats. */
  jumps: JumpClip[];
  /** The jump that answer and coach are about. */
  jump: JumpClip | null;
  /** Step answer: which rules this jump met. A rule nobody could measure is null, and is neither right nor wrong. */
  verdict: Verdict | null;
  /** AirPod against camera, for `jump`. Null when the AirPod could not time it. */
  check: FlightCheck | null;
  /** Where the running replay is. 'top' and 'end' always come, even when the 3D page does not answer. */
  moment: Moment | null;
  coach: CoachView;
  /** The best measured jump ever before this lesson, in cm, for this kind of jump. */
  before: number | null;
  /** True when `jump` just beat the best ever. */
  newBest: boolean;
  /** Step complete. */
  summary: Summary | null;
}

export interface Verdict {
  /** Every measured rule was met. Null when none could be measured. */
  right: boolean | null;
  rules: { rule: GameSpec['rules'][number]; value: number | null; met: boolean | null }[];
  /** The broken rule worth the most points: the one clear reason. */
  worst: GameSpec['rules'][number] | null;
}

/** Two separate measurements of the same time in the air. */
export interface FlightCheck {
  place: Place;
  cameraMs: number;
  airpodMs: number;
  /** False when they are further apart than both can be off. Then show both, and say that they disagree. */
  agree: boolean;
}

/** An average over the reps where the sensor really saw it. `best` is the best single one. */
export interface Measured { average: number; best: number; from: number }

export interface Summary {
  score: number;
  /** What the score would be if every rep of the game had met every rule. */
  most: number;
  reps: number;
  /** How many the game asked for. */
  asked: number;
  /** Reps that met every rule that could be measured. */
  clean: number;
  bestStreak: number;
  /** Only what a sensor measured. A metric that is missing was not measured: never show it as zero. */
  metrics: Partial<Record<keyof RepMetrics, Measured>>;
  seenBy: Record<Rep['seenBy'], number>;
  /** The highest or longest jump of this session. */
  bestJump: JumpClip | null;
  /** True when the player stopped before the end. */
  early: boolean;
}

/** What the sounds, the taps and the voice react to. Nothing here waits for an answer. */
export type FeelEvent =
  | { k: 'rep'; good: boolean; rep: number; left: number }
  /** The one thing to change. text is Rule.cue. */
  | { k: 'cue'; text: string }
  /** The number of this jump, when the replay ends. The top stays silent. */
  | { k: 'measured'; cm: number; best: boolean }
  | { k: 'setDone'; rest: boolean }
  | { k: 'restOver' }
  | { k: 'lost' }
  | { k: 'moment'; at: Moment }
  | { k: 'gameDone' }
  /** The player left. Silence at once. */
  | { k: 'stop' };

/** Starts a sensor. `fail` takes one plain sentence when it cannot run. Returns the function that stops it. */
export type Sensor<E> = (on: (e: E) => void, fail: (why: string) => void) => () => void;

/** What modules/body-pose gives back for the film of one jump. All times are on the Date.now() clock. */
export interface Film {
  /** About 30 a second, and every film frame around take-off and landing. Metres, already scaled with the player's height. */
  events: BodyEvent[];
  fps: number;
  /** Feet leave the floor and touch it again. offMs is how far each one can be off. */
  contact: { takeoff: number; land: number; offMs: number } | null;
  video: string;
  /** The side nearest the camera: only that one is measured. */
  side?: 'left' | 'right' | null;
  /** Which way the player faces along x. 0 is towards or away from the camera. */
  facing?: 1 | -1 | 0;
  /** One plain sentence when it could not be measured. */
  problem?: string | null;
}

/** The outside world. ports.ts makes the real one, so nothing else in flow/ imports a native module. */
export interface FlowPorts {
  body(o: { exercise: Exercise; bodyHeightCm: number | null }, on: (e: BodyEvent) => void, fail: (why: string) => void): () => void;
  airpods: Sensor<AirPodsEvent>;
  /** A jump was seen and its film is saved. Then the film is measured with `readFilm`. */
  onFilm?(on: (c: { uri: string }) => void): () => void;
  readFilm?(uri: string, bodyHeightCm: number, exercise: Exercise): Promise<Film>;
  /** Writes the path. onLesson gets the path so far, each time a lesson is finished. */
  planPath(goal: string, onLesson: (soFar: GoalPath) => void): Promise<GoalPath>;
  /** A path with no AI, at once: for practice, and when planPath fails. */
  savedPath(goal: string): GoalPath;
  coach?: {
    paired(): Promise<boolean>;
    pair(address: string, code: string): Promise<PairResult>;
    unpair(): Promise<unknown>;
    /** Sends one film. Returns the function that cancels it. */
    watch(jump: JumpClip, spec: GameSpec, on: (s: ClipState) => void): () => void;
  };
  stage(m: ToStage): void;
  feel(e: FeelEvent): void;
  /** Says 3, 2, 1, go. Calls back with each number, 0 is go. Returns the function that stops it. */
  countdown?(on: (n: 3 | 2 | 1 | 0) => void): () => void;
  /** Kept between sessions. */
  store?: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<unknown> };
}

export interface FlowActions {
  /** goal → building → path. */
  submit(goal: string): void;
  /** Opens the goal step to write one more. */
  newGoal(): void;
  openPath(id: string): void;
  /** Starts a lesson with its cards step, also when it has no question: the `how` lines are shown there. Locked lessons do nothing. */
  openLesson(id: string): void;
  answerCard(i: number): void;
  /** cards → place. */
  cardsDone(): void;
  /** place → setup. */
  placed(): void;
  setBodyHeight(cm: number): void;
  /** Turn made-up data on or off. Leaves a running lesson. */
  setPractice(on: boolean): void;
  /** Skips the hold and the count. For when hands-free starting does not work. */
  startNow(): void;
  /** See a jump again, by Rep.n. The current one when left out. */
  replay(n?: number): void;
  /** The player tapped to send this film to Astra. Nothing leaves the phone without it. */
  sendFilm(): void;
  /** Leaves answer or coach. */
  nextJump(): void;
  /** Any touch on answer or coach: stops it from moving on by itself. */
  touched(): void;
  skipRest(): void;
  /** Ends the lesson early and shows what was measured so far. */
  finish(): void;
  /** Same lesson once more, straight to setup. */
  again(): void;
  /** Back to the path, from anywhere. Leaves a running lesson. */
  home(): void;
  openYou(): void;
  openSettings(): void;
  /** The address and the 6 digits that the Mac shows. */
  pairCoach(address: string, code: string): void;
  unpairCoach(): void;
  /** Pass every message from the 3D page on. */
  fromStage(m: FromStage): void;
  /** Pass AppState changes on: in the background nothing is counted and no clock runs. */
  setActive(active: boolean): void;
}
