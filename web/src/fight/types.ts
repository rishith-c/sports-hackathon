import type { PoseFrame, Side } from '../types';

/**
 * The fight, one picture at a time. rules.ts makes it, stage.ts draws it, and nothing is worked out twice.
 * Metres and milliseconds. x runs along the platform, 0 in its middle. y is the height of the feet over the platform, 0 on it, less than 0 when falling past it.
 */
export const PLATFORM = 5;
/** Out here, or this far down, a fighter is gone. */
export const GONE = { side: 6.5, down: -3.5 } as const;

export type PunchKind = 'jab' | 'cross' | 'hook';
export type Who = 'you' | 'bot';
export type Act =
  | 'stand' | 'walk'
  /** The attack is shown before it comes. Only the bot does this. */
  | 'windup'
  /** The arm is on its way out and back. It lands at `lands`. */
  | 'punch'
  | 'guard' | 'dodge'
  /** Hit, still on the feet. */
  | 'hurt'
  /** Hit so hard that the feet left the platform. */
  | 'fly'
  /** Past the edge and on the way down. */
  | 'fall'
  /** Out of the picture, one life less. Not drawn. */
  | 'gone'
  /** Comes down onto the platform again. */
  | 'back'
  | 'won' | 'lost';

export interface Fighter {
  x: number;
  y: number;
  /** Metres a second. */
  vx: number;
  vy: number;
  /** 1 looks to the right (+x), -1 to the left. */
  facing: 1 | -1;
  /** Damage in percent, from 0. The higher, the further a hit throws. */
  percent: number;
  lives: number;
  /** The bar for the big punch, 0 to 1. At 1 the next fast punch is the big one. */
  bar: number;
  act: Act;
  /** How long this act has gone on, and how long it takes, in ms of the fight's clock. `length` is Infinity for standing, walking and a guard. */
  since: number;
  length: number;
  /** For windup and punch. */
  punch: PunchKind;
  hand: Side;
  /** A windup or punch that is the big one. */
  big: boolean;
  /** For a punch: 0 to 1, how hard. The real speed of the hand for you. */
  strength: number;
  /** For a punch: at this `since` the fist arrives. */
  lands: number;
  /** For a dodge: -1 leans away to the left of the picture, 1 to the right. 0 leans back. */
  lean: number;
  /** Nothing hits this fighter now: just back on the platform. */
  safe: boolean;
}

export interface Hit {
  /** Counts up, so that every hit is drawn and heard once. */
  id: number;
  /** On the fight's clock. */
  t: number;
  by: Who;
  punch: PunchKind;
  hand: Side;
  size: 'weak' | 'solid' | 'big';
  /** 0 to 1. */
  strength: number;
  /** Caught by the guard. */
  blocked: boolean;
  /** The big punch of the full bar. */
  special: boolean;
  /** A charged strike against a vulnerable fighter on their last life. */
  finish?: boolean;
  /** Percent added. */
  damage: number;
  /** Hits in a row, this one included. */
  combo: number;
  /** Where the fist met the body. */
  x: number;
  y: number;
}

/** Things that happen once. The page plays the sounds from these, the stage its effects. */
export type FightEvent = { id: number; t: number } & (
  | { k: 'hit'; hit: Hit }
  | { k: 'miss' | 'swing' | 'windup' | 'edge' | 'gone' | 'back' | 'full'; who: Who }
  | { k: 'dodged'; who: Who }
  | { k: 'go' | 'end' }
);

export interface FightState {
  phase: 'ready' | 'count' | 'fight' | 'over';
  /** The fight's clock. It runs slower than the wall's during slow motion. */
  t: number;
  /** ms since this phase began, on the same clock. */
  phaseT: number;
  /** 3, 2, 1 while counting, else 0. */
  count: number;
  /** Seconds left. */
  left: number;
  /** 1 is normal, less is slow motion. */
  pace: number;
  you: Fighter;
  bot: Fighter;
  level: number;
  /** What happened since the last picture. */
  events: FightEvent[];
  /** The hits of the last second and a half, oldest first. */
  hits: Hit[];
  /** The running combination of yours, 0 when it is over. */
  combo: number;
  winner: Who | null;
}

/** What the page calls on the stage, once for every picture. */
export interface FightStage {
  /** `live` is the player's own body from the camera, when it is seen: then the athlete's arms are the real ones. Null with an AirPod or the keys. */
  take(s: FightState, live: PoseFrame | null, rival?: PoseFrame | null): void;
}
