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
  save(progress: Progress): boolean | void | Promise<boolean | void>;
  /** Calendar clock for daily XP. Sensor timing uses frame.t and tick(now) instead. */
  today?(): Date;
}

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
}
export type Active = Attempt & { phase: 'getReady' | 'playing' | 'rest' };
export type Result = Attempt & { phase: 'result'; earned: Earned; saveError: string | null };
export type SessionState = Home | Selected | Active | Result;
