import { c } from './colors';
import type { PoseName } from './rig';
import { line, type Node } from './scene';

/**
 * What stands behind the character in the lesson pictures: how far, how deep, how high. The two answers to one question
 * use the same colours, so the picture never gives the answer away.
 */
const W = 7;
const head = (x: number, y: number, deg: number, s = 1): Node => {
  const r = (deg * Math.PI) / 180, p = (a: number) => `${(x + 15 * s * Math.cos(r + a)).toFixed(1)} ${(y + 15 * s * Math.sin(r + a)).toFixed(1)}`;
  return line(`M${p(Math.PI * 0.79)}L${x} ${y}L${p(-Math.PI * 0.79)}`, c.tick, W);
};
/** The way the hand goes, from one angle to another, a little outside it. */
const swing = (from: number, to: number, body: number, size: number): Node[] => {
  const at = (a: number) => { const r = (a * Math.PI) / 180; return [100 + size * Math.sin(r), body + size * Math.cos(r)] as const; };
  const pts = Array.from({ length: 25 }, (_, i) => at(from + ((to - from) * i) / 24)), [x, y] = pts[24]!, [px, py] = pts[22]!;
  return [line('M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L'), c.tick, W), head(+x.toFixed(1), +y.toFixed(1), (Math.atan2(y - py, x - px) * 180) / Math.PI)];
};
const down = (x: number, y: number, to: number): Node[] => [line(`M${x} ${y}V${to}`, c.tick, W), head(x, to, 90)];
const up = (x: number, y: number, to: number): Node[] => [line(`M${x} ${y}V${to}`, c.tick, W), head(x, to, -90)];
/** Where the top of the head was before. */
const was: Node = { tag: 'path', a: { d: 'M34-46H190', fill: 'none', stroke: c.edge, strokeWidth: 5, strokeLinecap: 'round', strokeDasharray: '1 13' } };
const ticks = (x0: number, x1: number, n: number, y: number): Node =>
  line(Array.from({ length: n }, (_, i) => `M${(x0 + ((x1 - x0) * i) / (n - 1)).toFixed(1)} ${y}v${i % 2 ? 7 : 12}`).join(''), c.tick, 5);

export const SKILLS = ['swing', 'swing-small', 'dip', 'dip-small', 'straight', 'bent', 'soft', 'stiff', 'forward', 'up', 'squat', 'pushup'] as const satisfies readonly PoseName[];
export type Skill = (typeof SKILLS)[number];

export const around: Record<Skill, { under?: Node[]; over?: Node[] }> = {
  swing: { under: swing(-112, 104, 88, 86) },
  'swing-small': { under: swing(-46, 46, 72, 96) },
  dip: { under: [was, ...down(216, -40, 2)] },
  'dip-small': { under: [was, ...down(216, -40, -26)] },
  straight: { under: up(216, 176, 40) },
  bent: { under: up(216, 176, 128) },
  soft: { under: [line('M44 168q-14 6-14 18M176 168q14 6 14 18', c.blue, W)] },
  stiff: { under: [line('M40 150 24 142M34 172H14M180 150l16-8M186 172h20', c.red, W)] },
  forward: { under: [
    { tag: 'path', a: { d: 'M-10 170C40-30 200-30 232 166', fill: 'none', stroke: c.edge, strokeWidth: 6, strokeLinecap: 'round', strokeDasharray: '1 14' } },
    line('M-14 190H236', c.tick, 5), ticks(-14, 236, 9, 190)] },
  up: { under: [line('M222 186V-68M210-68h24', c.tick, 6), line('M212 186h10M214 150h8M212 114h10M214 78h8M212 42h10M214 6h8M212-30h10', c.tick, 5)] },
  squat: { under: [was] },
  pushup: { under: [line('M-14 184H232', c.edge, 5)] },
};
export const SKILL_BOX = { x: -24, y: -80, w: 286, h: 286 } as const;

/** The five places, close up on the part that matters. Square. */
export const SPOTS = {
  ears: { pose: 'on-ears', box: { x: -8, y: -24, w: 236, h: 236 } },
  waist: { pose: 'on-waist', box: { x: 20, y: 12, w: 184, h: 184 } },
  ankle: { pose: 'on-ankle', box: { x: 54, y: 72, w: 130, h: 130 } },
  wrist: { pose: 'on-wrist', box: { x: 106, y: 10, w: 156, h: 156 } },
  pocket: { pose: 'on-pocket', box: { x: 20, y: 12, w: 184, h: 184 } },
} as const satisfies Record<string, { pose: PoseName; box: { x: number; y: number; w: number; h: number } }>;
export type Spot = keyof typeof SPOTS;
