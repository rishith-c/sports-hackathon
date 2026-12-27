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
export const EXERCISES = ['pushup', 'squat', 'broadjump', 'highjump', 'dink', 'punch'] as const;
export type Exercise = (typeof EXERCISES)[number];
/** Hits of the hand: a soft pickleball shot and a boxing punch. One rep is one hit, counted by hits.ts. Their units are ready-made, in sports.ts: no planner writes them. */
export const isHit = (e: Exercise): e is 'dink' | 'punch' => e === 'dink' || e === 'punch';
/** Jumps come first in the demo. highjump is a standing jump straight up. For a jump, one rep is one jump. */
export const isJump = (e: Exercise) => e === 'broadjump' || e === 'highjump';

/** A jab comes from the hand of the front foot, a cross from the other one, a hook goes round with a bent arm. */
export const PUNCHES = ['jab', 'cross', 'hook'] as const;
export type Punch = (typeof PUNCHES)[number];

/** Where the player is asked to put one AirPod or both. The app asks for the place that measures this movement best. */
export const PLACES = ['ears', 'waist', 'foot', 'wrist', 'pocket'] as const;
export type Place = (typeof PLACES)[number];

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

  // Jumps only. Left out for other movements. For a jump, lowAngle is the knee angle at the bottom of the dip.
  /** Worked out from the time in the air (g x t x t / 8), in centimetres. */
  heightCm?: number | null;
  /** Broad jump. Toes at take-off to heels at landing, in centimetres, scaled from the player's own height. */
  distanceCm?: number | null;
  /** Time in the air, in milliseconds. */
  flightMs?: number | null;
  /** Camera. Knee angle at take-off. 180 is fully straight. */
  extendAngle?: number | null;
  /** Camera. How far the arms swung back behind the body before the jump, in degrees. */
  armSwing?: number | null;
  /** Camera. Broad jump. Direction of travel at take-off, in degrees above the floor. */
  takeoffAngle?: number | null;
  /** Camera. Knee angle at the lowest point of the landing. Smaller is softer. */
  landAngle?: number | null;
  /** AirPods. Hardest hit on landing, in g, at the place where the AirPod is worn. */
  impact?: number | null;

  // Hits of the hand only. Never the speed of a ball: nothing here measures one.
  /** Fastest turn of the forearm, in degrees a second. From the AirPod under a wristband, or from the tracked arm when seenBy is 'camera'. */
  handSpeed?: number | null;
  /** How far handSpeed is from the player's own usual one, in percent. Null for the first hit. */
  speedOff?: number | null;
  /** Time since the hit before, in milliseconds, and how far that is off the player's own beat, in percent. */
  gapMs?: number | null;
  beatOff?: number | null;
  /** Camera. Elbow angle at the furthest reach. 180 is a straight arm. */
  elbowAngle?: number | null;
  /** Camera. From the furthest reach until the hand is back by the chin, in milliseconds. */
  guardMs?: number | null;
  /** From the call on screen to the first punch, in milliseconds. */
  callMs?: number | null;
  /** Camera. 100 when it was the punch that was called, else 0. Null when the camera could not tell. */
  rightPunch?: number | null;
}
export const METRICS = ['lowAngle', 'lineOff', 'downMs', 'upMs', 'shake', 'headTilt',
  'heightCm', 'distanceCm', 'flightMs', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'impact',
  'handSpeed', 'speedOff', 'gapMs', 'beatOff', 'elbowAngle', 'guardMs', 'callMs', 'rightPunch'] as const satisfies readonly (keyof RepMetrics)[];

/** One finished repetition. Made by reps.ts. */
export interface Rep extends RepMetrics {
  n: number;
  start: number;
  bottom: number;
  end: number;
  /** Which sensors saw this rep. */
  seenBy: 'camera' | 'airpods' | 'both';
  /** Hits only, from the camera: which hand, and which punch. Null when it could not tell. */
  hand?: 'left' | 'right' | null;
  punch?: Punch | null;
  /** Push-ups only: the one thing that kept this repetition from being clean, null when it was clean. Left out where nobody judged it. */
  flaw?: string | null;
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
  /** Where the AirPods go for this game. Ears when left out. */
  airpods: z.enum(PLACES).optional(),
  /** Boxing. The app calls these out one after the other, and only answers to a call count. */
  calls: z.array(z.array(z.enum(PUNCHES)).min(1)).optional(),
});
export type GameSpec = z.infer<typeof GameSpec>;
export type Rule = z.infer<typeof Rule>;

/** One filmed jump, measured. The 3D athlete replays it and Astra watches the same clip. */
export interface JumpClip {
  exercise: 'broadjump' | 'highjump';
  rep: Rep;
  /** Tracked frames from just before the dip to just after the landing, on one clock in milliseconds. */
  frames: PoseFrame[];
  takeoff: number;
  top: number;
  land: number;
  /** How many centimetres heightCm can be off, from the camera's frame rate. */
  heightError: number | null;
  /** How many centimetres distanceCm can be off, either way. */
  distanceErrorCm?: number | null;
  /** A foot moved on right after the landing: a step back, forwards or to the side. The jump counts, and the screen says so. */
  stepped?: boolean;
  /** He landed outside the picture, so there is no distance. */
  cut?: boolean;
  /** The film on the phone. null for practice jumps. */
  video: string | null;
  /** True for a sample by the made-up player. The screen must say so, and it never enters the best numbers. */
  madeUp?: boolean;
}

/** What Astra says after watching the clip. Words only: every number on screen comes from our own measuring. */
export interface CoachNote {
  /** One thing done well. */
  good: string;
  /** The one thing to change next. */
  fix: string;
  why: string;
  /** Short enough to say out loud. */
  cue: string;
  /** Moments worth looking at, on the clip's own clock in milliseconds. */
  moments: { t: number; text: string }[];
  /** False when the clip does not show the jump well enough to judge. */
  clear: boolean;
}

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
