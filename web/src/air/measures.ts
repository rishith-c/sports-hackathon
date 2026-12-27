import type { Place } from '../contract';

/** What one AirPod can really measure at each place, in the words the player reads. Sources and errors are in docs/airpods.md. */
export const measures: Record<Place, string[]> = {
  ears: ['Time in the air and jump height', 'How hard you land', 'How still you balance', 'Running steps a minute', 'Push-ups and squats, counted', 'Nod for yes, shake for no'],
  waist: ['Time in the air and jump height', 'How hard you land', 'Squats, counted'],
  wrist: ['How fast your arm turns', 'Punches and paddle shots, counted'],
  ankle: ['Steps a minute'],
  pocket: ['Steps a minute'],
};
