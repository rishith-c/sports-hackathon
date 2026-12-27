import { z } from 'zod';

/**
 * How to measure one movement from the 33 body joints. The library has ready-made ones, and the AI fills one in for anything else.
 * Kept small and flat on purpose, so that a small AI model on a phone can write it.
 */
export const JOINTS = ['elbow', 'knee', 'hip', 'shoulder'] as const;
export type JointName = (typeof JOINTS)[number];
export const POSITIONS = ['standing', 'faceDown', 'faceUp', 'hanging', 'sitting', 'side'] as const;
export type Position = (typeof POSITIONS)[number];

export const Move = z.object({
  name: z.string().describe('Short everyday name, such as "Pull-up"'),
  kind: z.enum(['reps', 'hold', 'cycle']).describe('reps: there and back, counted. hold: stay still, timed. cycle: left and right take turns, as in running'),
  joint: z.enum(JOINTS).describe('The joint whose angle changes most. For a hold, the joint that must stay in place'),
  rest: z.number().describe('Angle of that joint in degrees between repetitions. 180 is straight. For the shoulder, 0 is arm down and 180 is arm overhead. For a hold, the same as turn'),
  turn: z.number().describe('Angle in degrees at the far end of a good repetition, or the angle to hold'),
  first: z.enum(['down', 'up']).describe('Which way the body or the weight goes first. down: squat, push-up. up: pull-up, sit-up, biceps curl'),
  position: z.enum(POSITIONS).describe('Body position between repetitions, or during the hold'),
  straight: z.boolean().describe('True when shoulders, hips and ankles must stay in one line, as in a push-up or plank'),
  sides: z.enum(['both', 'either']).describe('both: left and right move together. either: one side at a time'),
  view: z.enum(['side', 'front']).describe('How the player stands to the camera, so that the joint can be seen bending'),
  cue: z.string().describe('Said when a repetition does not go far enough. Eight words at most'),
  how: z.array(z.string()).describe('Two or three short lines that explain how to do it'),
});
export type Move = z.infer<typeof Move>;

/** What the AI answers for a movement that is not in the library. It may also say no. */
export const MoveAnswer = z.object({
  canMeasure: z.boolean().describe('False when one camera cannot see it: tiny movements, wrists, fingers, neck, breathing, or moving out of the picture'),
  move: Move.nullable(),
  why: z.string().describe('When canMeasure is false, one short plain sentence that says why'),
});
export type MoveAnswer = z.infer<typeof MoveAnswer>;

export type Checked = { ok: true; move: Move } | { ok: false; why: string };

const REASONS = { shape: 'The AI did not describe this movement clearly enough to measure it.', small: 'This movement is too small for one camera to measure.' };

/** Checks what the AI wrote before anything is measured with it. Never repairs a bad answer by guessing. */
export function checkMove(answer: unknown): Checked {
  const parsed = MoveAnswer.safeParse(answer);
  if (!parsed.success) return { ok: false, why: REASONS.shape };
  const { canMeasure, move, why } = parsed.data;
  if (!canMeasure) return { ok: false, why: why.trim() || REASONS.small };
  if (!move) return { ok: false, why: REASONS.shape };
  const angle = (v: number) => Number.isFinite(v) && v >= 0 && v <= 180;
  if (!angle(move.rest) || !angle(move.turn) || !move.name.trim()) return { ok: false, why: REASONS.shape };
  if (move.kind !== 'hold' && Math.abs(move.turn - move.rest) < 20) return { ok: false, why: REASONS.small };
  const short = (s: string, n: number) => (s.trim().length > n ? `${s.trim().slice(0, n - 1).trimEnd()}…` : s.trim());
  return { ok: true, move: { ...move, name: short(move.name, 40), cue: short(move.cue, 60), how: move.how.map((h) => short(h, 90)).filter(Boolean).slice(0, 3) } };
}
