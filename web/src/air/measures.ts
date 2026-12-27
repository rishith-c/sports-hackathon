import type { Place } from '../contract';

/** What one AirPod can really measure at each place, in the words the player reads. Sources and errors are in docs/airpods.md. */
export const measures: Record<Place, string[]> = {
  ears: ['Time in the air and jump height', 'How hard you land', 'How still you balance', 'Running steps a minute', 'Push-ups and squats, counted', 'Nod for yes, shake for no'],
  waist: ['Time in the air and jump height', 'How hard you land'],
  wrist: ['How fast your arm turns', 'Punches and paddle shots, counted'],
  /** One foot, for a broad jump without a camera. foot.ts */
  foot: ['Time in the air', 'How far your legs come up', 'Toes up or flat when you land', 'A clean landing, or a step after it', 'How still you stand after it', 'About how far you jump'],
  // A thigh swings, so it is never weightless in a jump, and StepRate was only tried on the head.
  pocket: [],
};
