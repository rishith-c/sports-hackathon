import { c } from './colors';
import type { Placed } from './rig';

/**
 * The drawing of the character, back to front, as data. `m`, `d` and `o` name the numbers that rig() works out for a
 * moving part: its matrix, its path, and whether it shows. The shapes and their numbers are Suhas's (mascot.ts).
 */
export interface Node {
  tag: 'g' | 'path' | 'ellipse' | 'rect';
  m?: string; md?: string; o?: string;
  /** Fixed attributes. */
  a?: Record<string, string | number>;
  /** A fixed matrix. */
  at?: number[];
  kids?: Node[];
}

export const LINE = 4.3;
const g = (move: { m?: string; o?: string; at?: number[] }, ...kids: Node[]): Node => ({ tag: 'g', ...move, kids });
/** An outlined shape. */
export const shape = (d: string, fill: string, stroke: string = c.line, w = LINE): Node =>
  ({ tag: 'path', a: { d, fill, stroke, strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round' } });
/** Flat colour, no outline. */
export const flat = (d: string, fill: string): Node => ({ tag: 'path', a: { d, fill } });
/** A line. */
export const line = (d: string, stroke: string = c.line, w = LINE, cap: 'round' | 'butt' = 'round'): Node =>
  ({ tag: 'path', a: { d, fill: 'none', stroke, strokeWidth: w, strokeLinecap: cap, strokeLinejoin: 'round' } });
export const oval = (cx: number, cy: number, rx: number, ry: number, fill: string): Node => ({ tag: 'ellipse', a: { cx, cy, rx, ry, fill } });
export const box = (x: number, y: number, width: number, height: number, rx: number, fill: string, stroke: string = c.line, w = LINE): Node =>
  ({ tag: 'rect', a: stroke === 'none' ? { x, y, width, height, rx, fill } : { x, y, width, height, rx, fill, stroke, strokeWidth: w } });
const limb = (md: string, o?: string, w = 13): Node => ({ tag: 'path', md, ...(o ? { o } : {}), a: { fill: 'none', stroke: c.line, strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round' } });

/** One AirPod with its bud toward x+ : the stem hangs down. */
const pod: Node[] = [shape('M-7-9C1-13 9-9 9-1 9 5 5 8 1 8v15c0 7-10 7-10 0V-1c0-4 0-6 2-8Z', c.white, c.line, 3.6), line('M2-3q3 1 3 4', c.line, 3)];
const podFlipped: Node[] = [shape('M7-9C-1-13-9-9-9-1-9 5-5 8-1 8v15c0 7 10 7 10 0V-1c0-4 0-6-2-8Z', c.white, c.line, 3.6), line('M-2-3q-3 1-3 4', c.line, 3)];
/** The same AirPod, larger, for the pictures of where it goes. */
const bigPod: Node[] = [{ tag: 'g', at: [1.35, 0, 0, 1.35, 0, 0], kids: pod }];
/** Three short lines that say: here. They fan out toward an angle. */
const gleam = (deg: number): Node => {
  const r = (deg * Math.PI) / 180;
  return { tag: 'g', at: [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0], kids: [
    { tag: 'g', m: 'gleam', o: 'gleam', kids: [line('M20 0h10M17-13l8-6M17 13l8 6', c.tick, 5.5)] }] };
};

const shoeLeft = [shape('M93 164c-2-13-33-9-38 5-10 25 38 19 43 12q3-10-5-17Z', c.red), line('M70 165l4 4', c.white, 5), shape('M53 177q20 4 45-3v8q-43 10-45-5Z', c.white)];
export const shoeRight = [shape('M126 164c2-13 33-9 38 5 10 25-38 19-43 12q-3-10 5-17Z', c.red), line('M149 165l-4 4', c.white, 5), shape('M166 177q-20 4-45-3v8q43 10 45-5Z', c.white)];
/** The right shoe under the left ankle, for a side view. */
const shoeSide = shoeRight;

const mitt = [
  shape('M48 79 29 87q-13-5-14-21c0-6 5-10 10-10q5-8 14-3 10-2 12 9c10 4 8 15-3 17Z', c.white),
  line('M51 62q-13-2-12 13', c.line, 3),
];
const cuff: Node = { tag: 'g', at: [0.951, -0.309, 0.309, 0.951, -24.7, 16.3], kids: [box(27, 80, 25, 13, 6, c.cuff)] };
const pointer = [
  shape('M31 83C19 80 14 70 17 61c2-8 10-11 17-9V32c0-10 15-10 15 0v23c9 1 14 9 12 17-2 9-9 13-15 13Z', c.white),
  line('M34 53q6 1 8 7M20 68q8-3 13 2', c.line, 3),
];
const grip = [
  shape('M20 56c0-7 5-10 12-10h20c8 0 12 4 12 11s-3 9-7 9c4 1 5 12-4 13L31 84c-10 0-12-9-11-28Z', c.white),
  line('M44 57h14M45 67h12', c.line, 3),
];
/** The open glove with its cuff, for the small pictures. */
export const cuffed: Node[] = [cuff, ...mitt];
const hand = (id: string): Node[] => [
  ...(id === 'L' ? [] : [g({ o: 'band' }, g({ at: [-1, 0, 0, 1, 4, 82] }, gleam(-20)), g({ at: [-0.86, 0, 0, 0.86, 11, 82] }, g({ m: 'slip' }, ...bigPod)),
    shape('M2 92q31 8 62 0 4 12 0 24-31 8-62 0-4-12 0-24Z', c.white), line('M1 104q32 8 64 0', c.band, 8, 'butt'))]),
  cuff, g({ o: 'mitt' + id }, ...mitt), g({ o: 'pointer' + id }, ...pointer), g({ o: 'grip' + id }, ...grip),
];

const eye = (x: number, side: 'L' | 'R'): Node => g({ m: 'eye' + side },
  g({ o: 'eyeOpen' + side }, oval(x, 95, 10, 14, c.line), oval(x + 3, 90, 3.8, 3.8, c.white)),
  g({ o: 'eyeHappy' }, line(`M${x - 11} 99q10-20 21 0`, c.line, 7)),
  g({ o: 'eyeTight' }, line(side === 'L' ? 'm77 89 17 6-17 6' : 'm150 89-17 6 17 6', c.line, 6)),
  g({ o: 'eyeSleep' }, line(`M${x - 11} 93q11 12 22 0`, c.line, 6)));
const lid = (x: number, side: string): Node => g({ m: 'lid' + side, o: 'lid' + side },
  flat(`M${x - 15} 95v-17h30v17Z`, c.body), line(`M${x - 12} 95h24`, c.line, 5.5));


const zed = (k: number): Node => g({ m: 'zed' + k, o: 'zed' + k }, line('M-7-7H7L-7 7H7', c.blueShade, 6));
const dot = (k: number): Node => g({ m: 'dot' + k, o: 'dot' + k }, shape('M-6 0a6 6 0 1 1 12 0a6 6 0 1 1-12 0Z', c.white, c.line, 2.6));

/** The phone's back, held upright. Its middle is at (-20, -26) from the wrist of the right hand. */
const phone = [
  box(-54, -64, 47, 84, 9, c.court), box(-48, -58, 20, 20, 6, c.steel), oval(-42.500, -52.500, 3.4, 3.4, c.line), oval(-34, -44, 3.4, 3.4, c.line),
  oval(-17, -53, 4, 4, c.red),
];
/** A magnifying glass with the eye behind it, larger. */
const glass = [
  line('M0 6V-34', c.line, 13), line('M0 4V-32', c.gold, 5),
  shape('M-25-57a25 25 0 1 1 50 0a25 25 0 1 1-50 0Z', '#dff2ff', c.line, 11),
  g({ m: 'bigEye' }, oval(0, -57, 12, 16.500, c.line), oval(3.5, -63, 4.4, 4.4, c.white)),
  line('M-25-57a25 25 0 1 1 50 0a25 25 0 1 1-50 0Z', c.gold, 4.4),
];

export const character: Node[] = [
  g({ m: 'shadow' }, oval(110, 185, 71, 8, c.shadow)),
  g({ m: 'ticks', o: 'ticks' }, line('M37 21 30 7M17 21 7 11m184 10 7-14m13 14 10-10', c.tick, 6)),
  g({ m: 'tickR', o: 'tickR' }, line('m182 33 4-11m9 20 11-7', c.tick, 6)),
  limb('legA', undefined, 14), limb('legB', undefined, 14),
  g({ m: 'footA' }, g({ o: 'shoeL' }, ...shoeLeft), g({ o: 'shoeS', at: [1, 0, 0, 1, -43, 0] }, ...shoeSide)),
  g({ m: 'footB' },
    g({ o: 'sock' },
      g({ at: [1, 0, 0, 1, 148, 120] }, gleam(-40)), g({ at: [1, 0, 0, 1, 143, 123] }, g({ m: 'slip' }, ...bigPod)),
      shape('M112 130q19 6 38 0l-1 42h-35Z', c.white), line('M112 141q19 6 38 0M113 151q19 6 36 0', c.band, 5.5, 'butt')),
    ...shoeRight),
  limb('armBL', 'armBL'), g({ m: 'handBL', o: 'armBL' }, ...hand('L')),
  limb('armBR', 'armBR'), g({ m: 'handBR', o: 'armBR' }, ...hand('R')),
  g({ m: 'body' },
    g({ m: 'tail2' }, shape('M46 72Q22 70 21 89l14-6 5 8q15-9 19-33Z', c.red)),
    g({ m: 'tail1' }, shape('M59 58C42 28 28 44 9 30l6 18-10 5q17 15 47 8Z', c.red)),
    shape('M46 97c0-46 24-77 64-77 41 0 66 31 66 77q0 64-66 64T46 97Z', c.body),
    flat('M51 84q6 66 74 63 27-1 42-20-11 31-57 31-67 0-59-74Z', c.bodyShade),
    line('M80 40q12-11 33-11', c.shine, 7),
    g({ m: 'cheekL' }, oval(73, 112, 10, 5, c.cheek)), g({ m: 'cheekR' }, oval(154, 112, 10, 5, c.cheek)),
    eye(88, 'L'), eye(139, 'R'), lid(88, 'L'), lid(139, 'R'),
    { tag: 'path', md: 'mouth', a: { fill: c.line, stroke: c.line, strokeWidth: 4.6, strokeLinecap: 'round', strokeLinejoin: 'round' } },
    g({ m: 'tongue', o: 'tongue' }, flat('M105 125q9-9 18-2-9 12-18 2Z', c.tongue)),
    shape('M44 52q64-21 132-1c6 2 6 30 0 28Q113 62 45 80q-8-3-1-28Z', c.white),
    line('M45 65q63-18 131-1', c.band, 10, 'butt'),
    g({ o: 'atEars' },
      g({ m: 'podL' }, g({ at: [1.15, 0, 0, 1.15, 50, 97] }, ...podFlipped)), g({ m: 'podR' }, g({ at: [1.15, 0, 0, 1.15, 171, 97] }, ...pod)),
      g({ at: [1, 0, 0, 1, 184, 98] }, gleam(0)), g({ at: [1, 0, 0, 1, 36, 98] }, gleam(180))),
    g({ o: 'shorts' },
      g({ o: 'atWaist' }, g({ at: [1, 0, 0, 1, 162, 112] }, gleam(-42)), g({ at: [1, 0, 0, 1, 158, 114] }, g({ m: 'slip' }, ...bigPod))),
      shape('M48 126Q110 152 174 124l3 64q-22 9-48 5l-10-24h-16l-10 24q-24 4-46-5Z', c.blue),
      line('M111 146v22', c.line, 3.4),
      g({ o: 'atPocket' },
        g({ at: [1, 0, 0, 1, 156, 160] }, gleam(-8)), g({ at: [0.88, 0, 0, 0.88, 145, 157] }, g({ m: 'slip' }, ...bigPod)),
        shape('M126 164q20 0 40-5l2 20q-3 9-19 10-17 0-21-8Z', '#8fd2ff')),
      shape('M46 119Q110 145 176 117q5 8 0 17-66 28-129 2-6-8-1-17Z', c.white), line('M47 127q64 26 129-1', c.band, 5, 'butt'))),
  limb('armFL', 'armFL'), limb('armFR', 'armFR'),
  g({ m: 'held', o: 'phone' }, ...phone), g({ m: 'held', o: 'glass' }, ...glass),
  g({ m: 'handFL', o: 'armFL' }, ...hand('L')), g({ m: 'handFR', o: 'armFR' }, ...hand('R')),
  g({ m: 'held', o: 'board' }, { tag: 'g', at: [0.978, 0.208, -0.208, 0.978, 3.54, 1.35], kids: [
    box(-20, -58, 43, 61, 6, c.gold), box(-13, -49, 29, 43, 3, c.white, 'none'), line('m-8-29 7 8 12-16', '#00b590', 5), box(-7, -62, 18, 10, 4, c.steel)] }),
  g({ o: 'drops' },
    g({ m: 'drop1', o: 'drop1' }, shape('M170 61q-26 32-1 34 23-3 1-34Z', c.blue, c.blueShade)),
    g({ m: 'drop2', o: 'drop2' }, flat('M187 46q-14 18 0 19 13-2 0-19Z', c.blue))),
  zed(0), zed(1), zed(2), dot(0), dot(1), dot(2),
];
/** All of the drawing, with room above for a jump. */
export const FRAME = { x: -42, y: -84, w: 304, h: 290 } as const;
export const SIZE = { w: 220, h: 202 } as const;

/** One moment of a moving drawing, as fixed shapes. */
export function freeze(nodes: Node[], p: Placed): Node[] {
  return nodes.flatMap(({ m, md, o, a, at, kids, tag }) => {
    if (o && !p.o[o]) return [];
    const matrix = m ? p.m[m] : at;
    return [{ tag, ...(a || md ? { a: { ...a, ...(md ? { d: p.d[md]! } : null) } } : null), ...(matrix ? { at: matrix } : null), ...(kids ? { kids: freeze(kids, p) } : null) } as Node];
  });
}
