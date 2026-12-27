import { c } from './colors';
import { posed, rig, type PoseName } from './rig';
import { box, character, cuffed, flat, freeze, line, oval, shape, type Node } from './scene';
import { around } from './skills';

/**
 * How the phone stands while you jump, seen from behind the phone: it looks at the jumper from the side, and its screen
 * shows what it sees. Square, 260 x 260.
 */
export const SETUP = 260;
const place = (kids: Node[], x: number, y: number, s: number): Node => ({ tag: 'g', at: [s, 0, 0, s, x, y], kids });
const one = (pose: PoseName, t: number): Node[] => freeze(character, rig(posed(pose, t)));

const jumper = [...around.forward.under!.slice(0, 1), ...one('forward', 0)];
/** The far ground, and the jumper on it. */
export const far: Node[] = [flat('M4 116h252q0 8-8 8H12q-8 0-8-8Z', c.edge), place(jumper, 66, 32, 0.45)];

/** The phone's screen side, 62 x 104, its middle at 0, 0. */
const phone: Node[] = [
  box(-33, -56, 66, 112, 12, c.court), { tag: 'rect', a: { x: -26, y: -49, width: 52, height: 98, rx: 6, fill: c.tile } },
  flat('M-26 20h52v4h-52Z', c.edge), place(jumper, -20.500, -17, 0.195), oval(0, 37, 6.5, 6.5, c.red), line('M-7-43H7', c.line, 4),
];

const bottle: Node[] = [
  shape('M0 0V-86q0-12 11-17v-14h24v14q11 5 11 17V0q-23 5-46 0Z', c.blue), box(8, -129, 30, 16, 5, c.court), line('M11-78v42', c.white, 6),
];

const lean: Node[] = [
  oval(134, 249, 84, 8, c.shadow), place(bottle, 146, 246, 0.9),
  { tag: 'g', at: [0.985, 0.174, -0.174, 0.985, 122, 192], kids: phone },
];

/** The friend's back: the same shape in blue with a gold band, so nobody mistakes who jumps. */
const glove = (x: number, y: number, deg: number, mirror: boolean): Node => {
  const r = (deg * Math.PI) / 180, a = Math.cos(r), b = Math.sin(r), k = mirror ? -1 : 1, s = 0.72;
  return { tag: 'g', at: [k * a * s, b * s, -k * b * s, a * s, x - s * (k * a * 40 - k * b * 88), y - s * (b * 40 + a * 88)], kids: cuffed };
};
const friend: Node[] = [
  { tag: 'g', at: [0.92, 0, 0, 0.92, 130, 164], kids: phone },
  place([
    line('M48 110Q12 96 40 36M172 110Q208 96 180 36', c.line, 14),
    shape('M44 97c0-46 25-77 66-77 41 0 66 31 66 77q0 64-66 64T44 97Z', c.blue),
    flat('M51 90q8 62 74 58 27-2 42-20-11 31-57 31-67 0-59-69Z', '#3a9fee'),
    shape('M108 66Q84 78 78 112l14-6 8 12q14-18 14-46ZM112 66q28 10 36 40l-14-3-6 12q-16-16-19-43Z', c.gold),
    shape('M44 46Q110 26 176 46q6 14 1 28Q110 52 43 74q-5-14 1-28Z', c.white), line('M44 60Q110 39 177 60', c.goldShade, 9, 'butt'),
    shape('M98 44h24q5 8 0 24H98q-5-14 0-24Z', c.gold),
  ], 53, 196, 0.7),
  glove(92, 214, 12, false), glove(168, 214, 12, true),
];

/** `near` is the phone and who holds it; `far` the jumper. Small pictures show only the near part, from `close`. */
export const setups = { lean: { near: lean, close: '62 122 138 138' }, friend: { near: friend, close: '54 108 152 152' } } as const;
export type Setup = keyof typeof setups;
