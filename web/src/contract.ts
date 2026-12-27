import type { Group } from 'three';
import { z } from 'zod';
import type { Heat } from './stage';
import type { PoseFrame } from './types';

/**
 * What the four jobs hand to each other. AGENTS.md says who makes and who uses each part.
 * Changing a name here breaks someone else, so tell the team before you do.
 */

/** One reading from AirPods worn in the ears, on the page clock in milliseconds. Made by head.ts. */
export interface HeadSample {
  t: number;
  /** Acceleration straight up, in g, with gravity taken out. This is what shows a push-up or a squat. */
  up: number;
  /** Acceleration in every other direction, in g. High means shaky. */
  side: number;
  /** Head tilt in degrees. */
  pitch: number;
  roll: number;
  /** How fast the head is turning, in degrees per second. */
  turn: number;
}

/** Only movements the app can really measure. The AI must pick one of these. */
export const EXERCISES = ['pushup', 'squat'] as const;
export type Exercise = (typeof EXERCISES)[number];

/** Everything measured about one repetition. A value is null when its sensor did not see it: never fill in a guess. */
export interface RepMetrics {
  /** Camera. Elbow angle (push-up) or knee angle (squat) at the lowest point, in degrees. Smaller is deeper. */
  lowAngle: number | null;
  /** Camera. Most the hips left the straight line from shoulder to ankle, in degrees. Push-ups only. */
  lineOff: number | null;
  /** Time going down and coming up, in milliseconds. */
  downMs: number | null;
  upMs: number | null;
  /** AirPods. Average sideways shake, in g. */
  shake: number | null;
  /** AirPods. How much the head tilted during the rep, in degrees. */
  headTilt: number | null;
}
export const METRICS = ['lowAngle', 'lineOff', 'downMs', 'upMs', 'shake', 'headTilt'] as const satisfies readonly (keyof RepMetrics)[];

/** One finished repetition. Made by reps.ts. */
export interface Rep extends RepMetrics {
  n: number;
  start: number;
  bottom: number;
  end: number;
  /** Which sensors saw this rep. */
  seenBy: 'camera' | 'airpods' | 'both';
}

const Rule = z.object({
  metric: z.enum(METRICS),
  is: z.enum(['atMost', 'atLeast']),
  value: z.number(),
  /** Said when the rule is broken. Eight words at most. */
  cue: z.string(),
  points: z.number(),
});

/** The game the AI writes from the player's goal. Checked with this schema on the server and again in the page. */
export const GameSpec = z.object({
  title: z.string(),
  goal: z.string(),
  exercise: z.enum(EXERCISES),
  sets: z.number(),
  repsPerSet: z.number(),
  restSeconds: z.number(),
  rules: z.array(Rule),
  /** One sentence on why this game helps with this goal. */
  why: z.string(),
});
export type GameSpec = z.infer<typeof GameSpec>;
export type Rule = z.infer<typeof Rule>;

/** What the screens and the 3D body show. Made by game/engine.ts. */
export interface GameState {
  phase: 'ready' | 'playing' | 'rest' | 'done';
  set: number;
  /** Reps finished in this set. */
  rep: number;
  score: number;
  /** Reps in a row with every rule met. */
  streak: number;
  /** 1 when the last rep met every rule, 0 when it met none. Drives how tightly the particles hold together. */
  form: number;
  cue: string | null;
  last: Rep | null;
}

/** A 3D body that stage.ts can show. The solid body already has group and pose. */
export interface BodyView {
  readonly group: Group;
  pose(frame: PoseFrame, heat: Heat): void;
  /** 0 to 1, from GameState.form. */
  setForm(form: number): void;
}
