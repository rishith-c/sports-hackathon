import type { TextStyle } from 'react-native';
import { Easing, ReduceMotion, type WithSpringConfig, type WithTimingConfig } from 'react-native-reanimated';

/** Every size, colour and timing the screens use. No other file writes a raw one. */

export const color = {
  paper: '#FFFFFF',
  panel: '#F1F4FF',
  ink: '#13205C',
  /** 5.3 to 1 on white. */
  soft: '#5A68A8',
  /** Outlines and the edge under a white card. */
  line: '#CBD5F4',
  /** The lanes in the background: seen, never read. */
  lane: '#E6EDFF',
  locked: '#DDE3F5',
  lockedEdge: '#C1CBE9',
  lockedIcon: '#8895C8',
  /** The court the athlete stands on, and what lies over it. */
  court: '#152A78',
  courtLight: '#1C3AA8',
  courtDeep: '#0C194E',
  onCourt: '#FFFFFF',
  onCourtSoft: '#D4E1FF',
  veil: 'rgba(19, 32, 92, 0.55)',
  clear: 'transparent',
} as const;

/** A colour with its darker edge underneath, a light stripe, the wash behind words, and the dark one for words on that wash. */
export interface Hue { fill: string; edge: string; shine: string; wash: string; line: string; text: string; onFill: string }
export const hue = {
  /** The main button, and "not yet". */
  red: { fill: '#D8174F', edge: '#A30E3A', shine: '#F0628A', wash: '#FFE4EB', line: '#F7B3C6', text: '#A30E3A', onFill: '#FFFFFF' },
  /** Right, and done. White on it is only for big bold words. */
  green: { fill: '#0F9A83', edge: '#0A7362', shine: '#5CCDBA', wash: '#D9F5EE', line: '#9ADFD0', text: '#0A6B5A', onFill: '#FFFFFF' },
  gold: { fill: '#FFBC32', edge: '#DE9311', shine: '#FFDB8F', wash: '#FFF1CF', line: '#FFD98A', text: '#7A4E00', onFill: '#13205C' },
  /** Picked, and "could not see it". Never a judgement. */
  blue: { fill: '#59BAFF', edge: '#2C8FD6', shine: '#A5DAFF', wash: '#E1F2FF', line: '#9FD6FF', text: '#0D4E86', onFill: '#13205C' },
  court: { fill: '#1C3AA8', edge: '#0F2167', shine: '#4863C9', wash: '#F1F4FF', line: '#CBD5F4', text: '#13205C', onFill: '#FFFFFF' },
} as const satisfies Record<string, Hue>;
export type HueName = keyof typeof hue;

/** The only gaps there are. */
export const space = { x4: 4, x8: 8, x12: 12, x16: 16, x24: 24, x32: 32, x48: 48 } as const;

export const size = {
  margin: 20,
  touch: 44,
  /** Chunky button: its face, and the darker edge it presses down onto. */
  button: 56,
  edge: 5,
  /** White cards. */
  cardEdge: 3,
  line: 2,
  corner: 16,
  round: 999,
  /** The thick bar and the light stripe on it. */
  bar: 16,
  barShine: 4,
  /** One step on the path. */
  step: 76,
  stepNow: 88,
  stepEdge: 7,
  /** From one step to the next, and how far the path swings to each side. */
  pitch: 124,
  swing: 92,
  track: 46,
  trackLine: 3,
  row: 64,
  icon: 24,
  iconSmall: 18,
  badge: 32,
  star: 22,
  starBig: 76,
  avatar: 44,
  day: 36,
  column: 400,
  /** The round the count stands in, and the height ruler with one tick a centimetre. */
  count: 260,
  ruler: 84,
  tick: 12,
  /** The drawings of jumps: how tall, how thick the line, and the dots on it. */
  chart: 84,
  chartLine: 5,
  dot: 5,
  dotBest: 8,
  dotRing: 3,
  hop: 4,
  hopBest: 6,
  hops: 72,
  hopNames: 24,
} as const;

/** How big the mascot and the pictures of ../art are, by where they stand. */
export const picture = {
  goal: 200, goalTyping: 96, building: 132, how: 220, ask: 180, answer: 136, place: 260, height: 170, setup: 72,
  coach: 180, rest: 190, complete: 190, next: 116, you: 116, trouble: 200, opening: 176, goalCard: 44,
} as const;

/** Parts of the screen, 0 to 1. */
export const share = { sideways: 0.44, film: 0.34, sheet: 0.8 } as const;

const heavy = 'SairaSemiCondensed-ExtraBold', bold = 'SairaSemiCondensed-Bold', medium = 'Saira-Medium', semi = 'Saira-SemiBold';

/** `grow` is how far Dynamic Type may enlarge a style. The big ones start big, so they stop sooner. */
export const type = {
  /** Read by someone standing three metres away: capitals 8 mm tall. */
  far: { fontFamily: heavy, fontSize: 72, lineHeight: 70, letterSpacing: -1.4, grow: 1 },
  title: { fontFamily: heavy, fontSize: 34, lineHeight: 38, letterSpacing: -0.6, grow: 1.25 },
  heading: { fontFamily: bold, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, grow: 1.35 },
  lead: { fontFamily: bold, fontSize: 20, lineHeight: 25, letterSpacing: -0.1, grow: 1.4 },
  text: { fontFamily: medium, fontSize: 17, lineHeight: 24, letterSpacing: -0.1, grow: 1.5 },
  strong: { fontFamily: semi, fontSize: 17, lineHeight: 24, letterSpacing: -0.1, grow: 1.5 },
  small: { fontFamily: medium, fontSize: 15, lineHeight: 20, letterSpacing: 0, grow: 1.5 },
  smallStrong: { fontFamily: semi, fontSize: 15, lineHeight: 20, letterSpacing: 0, grow: 1.5 },
} as const satisfies Record<string, TextStyle & { grow: number }>;
export type TypeName = keyof typeof type;

/** The huge numbers, cut to the exact height of their digits. Everything below 1 is a part of the font size, read from the font file. */
export const numeral = {
  family: heavy,
  /** far reads from three metres. near stands beside the athlete. */
  sizes: { far: { 1: 224, 2: 224, 3: 176 }, near: { 1: 128, 2: 128, 3: 128 }, small: { 1: 56, 2: 56, 3: 56 } } as Record<'far' | 'near' | 'small', Record<number, number>>,
  cap: 0.688,
  ascent: 1.135,
  tracking: -0.02,
  /** Empty space left of the first digit, so its edge meets the text below. */
  bearing: { '0': 0.042, '1': 0.012, '2': 0.041, '3': 0.036, '4': 0.025, '5': 0.055, '6': 0.042, '7': 0.026, '8': 0.039, '9': 0.037 } as Record<string, number>,
  unit: 0.32,
} as const;

const out = Easing.bezier(0.23, 1, 0.32, 1);
/** Fades stay on under Reduce Motion. Travel is switched off by hand where it happens. */
const timing = (duration: number, easing = out): WithTimingConfig => ({ duration, easing, reduceMotion: ReduceMotion.Never });
const spring = (duration: number, dampingRatio: number): WithSpringConfig => ({ duration, dampingRatio, reduceMotion: ReduceMotion.Never });

export const motion = {
  /** Leaving is quicker than arriving, and always comes first. */
  leave: timing(140),
  arrive: timing(320),
  rise: 14,
  /** Between things that arrive together, in milliseconds. */
  stagger: 60,
  press: timing(110),
  /** How much a touched word fades, and a touched icon shrinks. */
  fade: 0.45,
  shrink: 0.1,
  /** A chunky button goes down at once and comes back up with a little life. */
  down: timing(50),
  up: spring(260, 0.55),
  /** The bar filling, and the sheet sliding up. */
  fill: spring(620, 0.82),
  sheet: spring(420, 0.8),
  sheetLeave: timing(200),
  /** Something earned pops in: it starts small, never from nothing. */
  pop: { from: 0.6, spring: spring(420, 0.52) },
  /** A star or a number lands from above, heavy, with one give. */
  land: { from: 1.5, drop: -44, spring: spring(420, 0.55) },
  /** Between one star and the next. */
  star: 260,
  /** From the number landing to the answer sheet, so each is heard on its own. */
  answer: 360,
  /** From the number landing to the words under it. */
  under: 400,
  /** Lesson complete: the big sound first, then the stars; the new lesson opens after the streak. */
  done: 800,
  /** XP counting up. */
  count: 800,
  /** The open step on the path, hopping on the spot. */
  hop: { up: -9, rise: timing(280, Easing.bezier(0.33, 1, 0.68, 1)), fall: timing(240, Easing.bezier(0.32, 0, 0.67, 0)), rest: 1400 },
  keyboard: Easing.bezier(0.38, 0.7, 0.125, 1),
} as const;
export const timed = timing;
