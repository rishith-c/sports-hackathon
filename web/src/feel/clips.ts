// Written by the sound build, not by hand. [start, length] of each recording inside its file, in milliseconds. Sources: CREDITS.md

/** hits.webm */
export const HITS = {
  tap: [100, 105],
  right: [286, 383],
  wrong: [750, 166],
  'star-1': [997, 256],
  'star-2': [1334, 251],
  'star-3': [1665, 310],
  xp: [2056, 43],
  'lesson-done': [2180, 741],
  streak: [3001, 504],
  unlock: [3585, 514],
  takeoff: [4179, 176],
  land: [4436, 242],
  number: [4759, 225],
  count: [5065, 110],
  rep: [5255, 145],
  'punch-light': [5481, 120],
  'punch-light-2': [5681, 119],
  'punch-solid': [5880, 182],
  'punch-solid-2': [6143, 188],
  'punch-big': [6411, 267],
  'punch-block': [6758, 92],
  'punch-special': [6931, 384],
} as const;
export type Hit = keyof typeof HITS;
