import type { GameSpec, GameState, JumpClip, Rep } from '../contract';
import type { Earned, Lesson, Progress } from '../learn';
import type { HitOptions } from '../hits';
import type { MoveId } from '../moves';
import type { GameEngine } from './game';
import type { Plan } from './plans';

export interface SessionOptions {
  progress?: Progress;
  lessons?: Lesson[];
  makeGame?(spec: GameSpec): GameEngine;
  /** A validated game or a MoveAnswer. Treat the planner's output as untrusted. */
  planGame?(goal: string): Promise<unknown>;
  /** Optional /api/path client. When present, goals request a whole path. */
  planPath?(goal: string): Promise<unknown>;
  /** Hits of the hand: the moment one lands, before it is counted, and a combination to say out loud. */
  onHit?: HitOptions['onHit'];
  onCall?: HitOptions['onCall'];
  /** Another movement than the one of the lesson was seen. It is not counted, and this says which. */
  onOther?(say: string, cue: string): void;
  /** An AirPod on the foot finds broad jumps alone, with nobody in the picture. */
  foot?(): boolean;
  /** Why the camera has nothing to measure, asked when a game ends without one measured value. */
  unseen?(): Unseen;
  save(progress: Progress): boolean | void | Promise<boolean | void>;
  /** Calendar clock for daily XP. Sensor timing uses frame.t and tick(now) instead. */
  today?(): Date;
}

/** The camera gives no picture, nobody is in it, or somebody is but without the legs and feet. */
export type Unseen = 'nobody' | 'feet' | 'arms' | 'camera';

interface Common {
  progress: Progress;
  message: string | null;
}
export type Home = Common & { phase: 'home'; busy: boolean; closest: MoveId | null; showMoves?: boolean };
export type Selected = Common & Plan & { phase: 'lesson' };
interface Attempt extends Common, Plan {
  game: GameState;
  reps: Rep[];
  heldMs: number;
  paused: boolean;
  lastJump: JumpClip | null;
  /** The player is doing another movement than the one of the lesson. Shown until the right one is seen, or for a few seconds. */
  other?: { say: string; cue: string } | null;
  /** A sample by the made-up player. It earns nothing, and the screen must say so. */
  madeUp?: true;
}
export type Active = Attempt & { phase: 'getReady' | 'playing' | 'rest' };
export type Result = Attempt & { phase: 'result'; earned: Earned; saveError: string | null;
  /** Set when nothing at all was measured: then there is no advice, no percent and no streak to show. */
  nothing: Unseen | null };
export type SessionState = Home | Selected | Active | Result;
