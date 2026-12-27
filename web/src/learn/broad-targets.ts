import type { EvidenceId } from '../../server/know/evidence';

/**
 * What the studies say about each thing we can measure or decide in a standing broad jump. For the page, no server needed.
 * null means that we looked on 2026-12-27 and found no study. Then show the measured value, and call nothing good or bad.
 */
export interface BroadFact {
  /** What it is, in plain words. */
  what: string;
  unit: '°' | 'cm' | 's' | 'ms' | 'tries' | 'steps' | null;
  /** What to aim for, from low to high. */
  target: readonly [number, number] | null;
  /** How much further, in cm, in the study named. Not a promise for one player. */
  gainCm: number | null;
  study: EvidenceId | null;
  sure: 'strong' | 'some' | 'weak' | null;
  /** What has to be said with it. */
  note: string;
}

export const BROAD_TARGETS = {
  // What the jump is made of
  look: { what: 'Looking at a spot far ahead', unit: null, target: null, gainCm: 17, study: 'far-target', sure: 'some', note: '30 beginners, a cone 5 m ahead, against no cue at all. All studies on focus together show a much smaller effect.' },
  arms: { what: 'Swinging the arms', unit: '°', target: null, gainCm: 37, study: 'arms-far', sure: 'weak', note: 'Arms against no arms at all, in three men. No study says how far back is best.' },
  angle: { what: 'Take-off angle', unit: '°', target: [19, 27], gainCm: null, study: 'flat-angle', sure: 'weak', note: 'Five men. They chose 31 to 39 by themselves. Trained boys took off at 30, and at 25 in their longer jumps.' },
  feetAhead: { what: 'How far the feet land ahead of the body', unit: 'cm', target: null, gainCm: 12, study: 'feet-forward', sure: 'weak', note: '15 trained boys: 24 cm normally, 36 cm in their jumps with weights in the hands, which were 17 cm longer. Nobody tested it as a cue, so this is no target.' },
  dip: { what: 'Knee bend before the jump', unit: '°', target: null, gainCm: null, study: null, sure: null, note: 'No best depth found for this jump. Thirty beginners bent their knees by about 81 degrees, which is 99 on our scale, whatever the cue was.' },
  pushTime: { what: 'Push time', unit: 'ms', target: null, gainCm: null, study: null, sure: null, note: 'No study found that a shorter push goes further. In 15 trained boys the longer jumps had the longer push.' },
  airTime: { what: 'Time in the air', unit: 'ms', target: null, gainCm: null, study: null, sure: null, note: 'No target found. A reading only: a steeper jump also stays in the air longer.' },
  tuck: { what: 'Legs pulled up in the air', unit: null, target: null, gainCm: null, study: null, sure: null, note: 'No study found that measured it against the distance.' },
  toes: { what: 'Toes up at landing', unit: '°', target: null, gainCm: null, study: null, sure: null, note: 'No study found that measured it against the distance.' },
  steps: { what: 'Steps after landing', unit: 'steps', target: null, gainCm: null, study: null, sure: null, note: 'No study found. It is a rule of measuring: to the back of the nearest heel, so a step back costs distance.' },
  // How to practise
  practiceFirst: { what: 'Practice jumps before the first one that counts', unit: 'tries', target: null, gainCm: null, study: 'warm-up-first', sure: 'some', note: 'Adults jumped 12 cm further on a second test with no training at all, and without a learning period a change under 29 cm can be chance. So a gain on the first day is mostly getting used to it. How many jumps are enough was not in what we could read.' },
  tries: { what: 'Tries on one cue before the next', unit: 'tries', target: null, gainCm: null, study: null, sure: null, note: 'No study compared it. The study with the far spot used three tries for each cue.' },
  restBetween: { what: 'Rest between two tries', unit: 's', target: null, gainCm: null, study: null, sure: null, note: 'No study compared it for this jump. The study with the far spot used 30 s, and 2 minutes after every three tries.' },
  feedback: { what: 'Showing the number', unit: null, target: null, gainCm: null, study: 'number-every-jump', sure: 'some', note: 'After every jump: 14 % higher, after half of them 10 %, never 6 %. Jumps from a box, 34 people, not the broad jump.' },
  wording: { what: 'Cue about a place, not a body part', unit: null, target: null, gainCm: 13, study: 'far-target', sure: 'some', note: '217 cm looking at a cone, 204 cm thinking of the knee. A large review from 2024 says such effects are mostly near zero.' },
  weeks: { what: 'Training twice a week for eight weeks', unit: null, target: null, gainCm: 21, study: 'far-jumps-train-far', sure: 'some', note: 'Untrained boys of 13 and 14. Those who did not train gained 3 cm. Four sessions were too few in another study.' },
} as const satisfies Record<string, BroadFact>;

export type BroadId = keyof typeof BROAD_TARGETS;
