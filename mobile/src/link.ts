import type { Exercise, JumpClip } from '../../web/src/contract';
import type { PoseFrame } from '../../web/src/types';

/**
 * How the parts of the iPhone app talk to each other. Only the lead changes this file.
 * Game types (GameSpec, GameState, Rep, HeadSample) come from web/src/contract.ts and are shared with the web app.
 */

/** From modules/body-pose, once per tracked camera frame. */
export interface BodyEvent {
  /** 33 joints in the same order, units and directions as web/src/types.ts. t is Date.now()-style milliseconds. */
  frame: PoseFrame;
  /** 0 to 1. Below 0.3 the app says it cannot see you. */
  confidence: number;
  /** Which of the 33 joints Apple's tracker really saw. The rest are worked out from their neighbours. */
  seen: number[];
}

/** From modules/airpods-motion. Same JSON as the Mac bridge, so web/src/head.ts reads both. */
export type AirPodsEvent = { json: string };

/**
 * The 3D page runs in a web view behind the native screens. These are the only messages it takes.
 * The world: a grass summit above a sea of cloud, with the sun going down while you train. The athlete is made of grains.
 */
export type ToStage =
  /** Where the camera is. home: the sky and the clouds, no athlete. plan: the grains gather. ready and play: you, live. replay: your jump. result: held at the top of your best jump. */
  | { k: 'scene'; name: 'home' | 'plan' | 'ready' | 'play' | 'replay' | 'result' }
  /** 0 late afternoon, 0.5 sun on the clouds, 1 first stars. Moves slowly towards the value. It follows how far through the session you are. */
  | { k: 'sun'; v: number }
  /** A real tracked frame. Beats `move` while frames keep coming. */
  | { k: 'pose'; f: PoseFrame }
  /** Show this movement with a made-up athlete, when no real person is tracked. */
  | { k: 'move'; name: Exercise | null }
  /** Play a measured jump, slow at the top. The page answers with `moment` messages. */
  | { k: 'replay'; jump: JumpClip }
  /** 0 to 1 from GameState.form. 1 holds together, 0 comes apart in the wind. */
  | { k: 'form'; v: number }
  /** A rep just ended. */
  | { k: 'rep'; good: boolean }
  /** Where native screens cover the page, in points, so the athlete is framed in what is left. */
  | { k: 'inset'; top: number; bottom: number; left?: number; right?: number };

export type FromStage =
  | { k: 'ready' }
  | { k: 'fps'; v: number }
  | { k: 'error'; text: string }
  /** Where the replay is, so sound, touch and numbers land with the picture. */
  | { k: 'moment'; at: 'dip' | 'takeoff' | 'top' | 'land' | 'end' };

/** What modules/goal-ai gives back. source says who really wrote the game, and the screen must show it. */
export interface PlannedGame<Spec> {
  spec: Spec;
  source: 'on-device-ai' | 'saved';
  /** Why the saved game was used, in plain words. */
  note?: string;
}
